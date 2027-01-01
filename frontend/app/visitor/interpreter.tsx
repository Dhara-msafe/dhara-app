/**
 * Visitor help: the interpreter. The visitor and the officer take turns to
 * speak; each turn is written down, translated and read aloud. The written
 * translation always stays on the screen, also when no voice can play.
 */
import { alertPermissionBlocked } from '@/src/permissions/setup';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView, ActivityIndicator, Platform } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { Ionicons } from '@expo/vector-icons';
import { useAudioRecorder, RecordingPresets, setAudioModeAsync, AudioModule } from 'expo-audio';
import { theme } from '@/src/theme';
import { useVisitorSessionOrRedirect, interpreterLang, HINDI_LANG, STATE_LOCAL_LANG } from '@/src/visitor/session';
import { hasVoice, playVoice, primeVoice, stopVoice } from '@/src/visitor/speakForMe';
import { Btn, readingDirection, VisitorLoading } from '@/src/visitor/ui';
import { langName, wordsFor, type WordKey } from '@/src/visitor/words';
import { API_BASE, useAuth } from '@/src/auth';
import { ReportAnswer } from '@/src/chat/ReportAnswer';
import { whisperTranscribeFile } from '@/src/voice/stt';
import { claimMic, withMicLease, isMicHeldByEvidenceLocker, type MicLease } from '@/src/voice/micArbiterGuard';

const C = theme.colors;

type Mode = 'tourist' | 'official';
/** `check` is the translation turned back into the visitor's language, so the
 * visitor can see what the officer is really told. `speak` is false when the
 * words must not be read aloud (swear words the visitor reports). */
type Turn = { speaker: Mode; original: string; translated: string; from: string; to: string; speak: boolean; check?: string };
type Phase = 'idle' | 'recording' | 'working';
/** A line under the conversation when something did not work. */
type Notice = Extract<WordKey, 'signIn' | 'micOff' | 'micBusy' | 'notHeard' | 'iFail' | 'limit' | 'voiceFail' | 'insult' | 'tooLong'>;

// DHARA-B021: starts with the state's own language, and the visitor can
// always change it, because the officer may speak another one.
const OFFICER_LANGS = [HINDI_LANG, ...Object.values(STATE_LOCAL_LANG)]
  .filter((l, i, all) => all.findIndex((x) => x.code === l.code) === i);

function noticeFor(e: any): Notice {
  const message = String(e?.message || '');
  if (e?.status === 429) return 'limit';
  if (e?.status === 413) return 'tooLong';
  if (e?.insult) return 'insult';
  if (e?.status === 401 || message.includes('__session_expired__')) return 'signIn';
  // 400 from the listening step: the clip had no words, was too short or too quiet.
  if (message.includes('__no_recording__') || (message.includes('__transcribe_failed__') && e?.status === 400)) return 'notHeard';
  return 'iFail';
}

export default function InterpreterScreen() {
  const { token } = useAuth();
  const router = useRouter();
  const session = useVisitorSessionOrRedirect();
  const [mode, setMode] = useState<Mode>('tourist');
  const [pickedLang, setPickedLang] = useState<string | null>(null);
  const [showLangPicker, setShowLangPicker] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [heard, setHeard] = useState('');
  const [playing, setPlaying] = useState<number | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const t = wordsFor(session);
  const officerLang = pickedLang || (session ? interpreterLang(session) : HINDI_LANG).code;
  const srcLang = mode === 'tourist' ? t.code : officerLang;
  const tgtLang = mode === 'tourist' ? officerLang : t.code;
  // The visitor's own language by its own name, the officer's in the visitor's words.
  const nameOf = (code: string) => (code === t.code && session ? session.touristLang.native : langName(t, code));

  // Native: expo-audio recorder. Web: browser MediaRecorder (expo-audio can't record on web).
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const webRecorderRef = useRef<any>(null);
  const webStreamRef = useRef<any>(null);
  const webChunksRef = useRef<Blob[]>([]);
  const micLeaseRef = useRef<MicLease | null>(null);

  // Leaving the screen stops the voice and gives the microphone back.
  useEffect(() => () => {
    stopVoice();
    try { webStreamRef.current?.getTracks()?.forEach((track: any) => track.stop()); } catch {}
    micLeaseRef.current?.release();
  }, []);

  const translateText = useCallback(async (text: string, src: string, tgt: string): Promise<{ translated: string; speak: boolean }> => {
    const res = await fetch(`${API_BASE}/api/visitor/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ text, source_lang: src, target_lang: tgt }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error('translate'), { status: res.status, insult: body.detail?.code === 'insult' });
    const translated = String(body.translated_text || '').trim();
    if (!translated) throw new Error('translate');
    return { translated, speak: body.speak !== false };
  }, [token]);

  const speakTurn = useCallback(async (turn: Turn, index: number, again: boolean) => {
    if (!hasVoice(turn.to)) { setNotice('voiceFail'); return; }
    setNotice(null);
    setPlaying(index);
    const ok = await playVoice(turn.translated, turn.to, token, again ? 'replay' : undefined);
    setPlaying((now) => (now === index ? null : now));
    if (!ok) setNotice('voiceFail');
  }, [token]);

  // ── Main recording + translation flow ────────────────────────────────────
  const startRecording = useCallback(async () => {
    if (!token) { setNotice('signIn'); return; }
    stopVoice();
    setNotice(null);
    try {
      if (Platform.OS === 'web') {
        const nav = (globalThis as any).navigator;
        if (!nav?.mediaDevices?.getUserMedia) { setNotice('micOff'); return; }
        const stream = await nav.mediaDevices.getUserMedia({ audio: true });
        const WMR = (globalThis as any).MediaRecorder;
        const mimeType = WMR?.isTypeSupported?.('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus'
          : WMR?.isTypeSupported?.('audio/mp4') ? 'audio/mp4' : '';
        const mr = mimeType ? new WMR(stream, { mimeType }) : new WMR(stream);
        webChunksRef.current = [];
        mr.ondataavailable = (e: any) => { if (e.data?.size > 0) webChunksRef.current.push(e.data); };
        const lease = claimMic('interpreter_mic', () => { try { mr.stop(); } catch {} setPhase('idle'); });
        if (!lease.ok) { try { stream.getTracks().forEach((t: any) => t.stop()); } catch {} setNotice('micBusy'); return; }
        micLeaseRef.current = lease;
        mr.start();
        webStreamRef.current = stream;
        webRecorderRef.current = mr;
      } else {
        // P0-A: Check current status first — skip the dialog when already granted.
        let perm = await AudioModule.getRecordingPermissionsAsync();
        if (!perm.granted) {
          perm = await AudioModule.requestRecordingPermissionsAsync();
        }
        if (!perm.granted) {
          if (perm.canAskAgain === false) alertPermissionBlocked('Microphone is turned off', 'To use the interpreter by voice, allow Microphone for DHARA in your phone settings.');
          setNotice('micOff');
          return;
        }
        // BATCH A1: claim the mic lease BEFORE touching the shared audio
        // session — setAudioModeAsync is global and must never run ahead of
        // a lease check, or it can disrupt an active Evidence Locker recording.
        const claimResult = await withMicLease(
          'interpreter_mic',
          () => { try { recorder.stop(); } catch {} setPhase('idle'); },
          async () => {
            await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
            await recorder.prepareToRecordAsync();
          },
        );
        if (!claimResult.ok) { setNotice('micBusy'); return; }
        micLeaseRef.current = claimResult.lease;
        recorder.record();
      }
      setPhase('recording');
      setHeard('');
    } catch {
      micLeaseRef.current?.release(); micLeaseRef.current = null;
      setNotice('micOff');
    }
  }, [token, recorder]);

  // Stops whichever recorder is running; returns a URI whisperTranscribeFile can read ('' if nothing captured).
  const finishRecording = useCallback(async (): Promise<string> => {
    if (Platform.OS === 'web') {
      const mr = webRecorderRef.current;
      if (!mr) return '';
      const blob: Blob = await new Promise((resolve) => {
        mr.onstop = () => resolve(new Blob(webChunksRef.current, { type: mr.mimeType || 'audio/webm' }));
        mr.stop();
      });
      try { webStreamRef.current?.getTracks()?.forEach((t: any) => t.stop()); } catch {}
      webRecorderRef.current = null;
      webStreamRef.current = null;
      webChunksRef.current = [];
      micLeaseRef.current?.release(); micLeaseRef.current = null;
      return blob.size ? URL.createObjectURL(blob) : '';
    }
    try { await recorder.stop(); } catch {}
    // P0-C: never flip allowsRecording:false while the Evidence Locker holds
    // the shared session — this instance may already have been preempted.
    if (!isMicHeldByEvidenceLocker()) {
      try { await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }); } catch {}
    }
    micLeaseRef.current?.release(); micLeaseRef.current = null;
    return recorder.uri || '';
  }, [recorder]);

  const stopAndProcess = useCallback(async () => {
    primeVoice();
    setPhase('working');
    try {
      const uri = await finishRecording();
      if (!uri) throw new Error('__no_recording__');
      let text: string;
      try {
        ({ text } = await whisperTranscribeFile(API_BASE, token!, uri, srcLang));
      } finally {
        if (Platform.OS === 'web') URL.revokeObjectURL(uri);
      }
      if (!text.trim()) throw new Error('__no_recording__');
      setHeard(text);
      const turn: Turn = {
        speaker: mode, original: text, from: srcLang, to: tgtLang,
        ...await translateText(text, srcLang, tgtLang),
      };
      // On the screen first: the voice is extra and may not play.
      setTurns((prev) => [...prev, turn]);
      setPhase('idle');
      if (turn.speak) speakTurn(turn, turns.length, false);
      if (mode === 'tourist') {
        const index = turns.length;
        translateText(turn.translated, tgtLang, srcLang)
          .then(({ translated: check }) => setTurns((prev) => prev.map((x, i) => (i === index ? { ...x, check } : x))))
          .catch(() => {}); // An extra: the translation itself is on the screen.
      }
    } catch (e) {
      setPhase('idle');
      setNotice(noticeFor(e));
    }
  }, [mode, srcLang, tgtLang, token, turns.length, translateText, speakTurn, finishRecording]);

  const cancelRecording = useCallback(async () => {
    const uri = await finishRecording();
    if (uri && Platform.OS === 'web') URL.revokeObjectURL(uri);
    setPhase('idle');
  }, [finishRecording]);

  if (!session) {
    return <VisitorLoading />;
  }

  const isRecording = phase === 'recording';
  const idle = phase === 'idle';
  const textDirection = (code: string) => ({ writingDirection: code === 'ar' || code === 'ur' ? 'rtl' : 'ltr' } as const);

  return (
    <SafeAreaView style={[s.safe, readingDirection(t)]} edges={['bottom']}>
      <Stack.Screen options={{ title: t('interp') }} />
      <Pressable
        style={s.langs}
        onPress={() => setShowLangPicker((v) => !v)}
        disabled={!idle}
        accessibilityRole="button"
        accessibilityLabel={`${t('offLang')}: ${nameOf(officerLang)}`}
        accessibilityState={{ expanded: showLangPicker }}
        testID="visitor-officer-language"
      >
        <Text style={s.langsText}>{nameOf(t.code)}</Text>
        <Ionicons name="swap-horizontal" size={18} color={C.goldText} />
        <Text style={s.langsText}>{nameOf(officerLang)}</Text>
        <Ionicons name={showLangPicker ? 'chevron-up' : 'chevron-down'} size={16} color={C.primary} />
      </Pressable>
      {showLangPicker && (
        <View style={s.options}>
          <Text style={s.optionsTitle}>{t('offLang')}</Text>
          {OFFICER_LANGS.filter((l) => l.code !== t.code).map((l) => (
            <Pressable
              key={l.code}
              style={[s.option, officerLang === l.code && s.optionOn]}
              onPress={() => { setPickedLang(l.code); setShowLangPicker(false); }}
              accessibilityRole="button"
              accessibilityState={{ selected: officerLang === l.code }}
              testID={`visitor-officer-${l.code}`}
            >
              <Text style={[s.optionText, officerLang === l.code && s.optionTextOn]}>{langName(t, l.code)}</Text>
            </Pressable>
          ))}
        </View>
      )}

      <View style={s.modes}>
        {(['tourist', 'official'] as Mode[]).map((m) => (
          <Pressable
            key={m}
            style={[s.mode, mode === m && s.modeOn]}
            onPress={() => { setMode(m); setNotice(null); }}
            disabled={!idle}
            accessibilityRole="button"
            accessibilityState={{ selected: mode === m }}
            testID={`visitor-mode-${m}`}
          >
            <Ionicons name={m === 'tourist' ? 'person-outline' : 'shield-checkmark-outline'} size={16} color={mode === m ? '#fff' : C.onSurfaceSecondary} />
            <Text style={[s.modeText, mode === m && s.modeTextOn]}>{t(m === 'tourist' ? 'iSpeak' : 'offSpeaks')}</Text>
          </Pressable>
        ))}
      </View>

      <ScrollView
        ref={scrollRef}
        style={s.history}
        contentContainerStyle={s.historyContent}
        onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
      >
        {turns.length === 0 && idle && !notice && (
          <View style={s.empty}>
            <Ionicons name="language-outline" size={40} color={C.goldText} />
            <Text style={s.emptyText}>{t('iEmpty')}</Text>
          </View>
        )}
        {turns.map((turn, i) => (
          <View key={i} style={[s.bubble, turn.speaker === 'tourist' ? s.bubbleMe : s.bubbleOfficer]} testID="visitor-turn">
            <Text style={s.bubbleLabel}>{`${t(turn.speaker === 'tourist' ? 'you' : 'officer')} · ${nameOf(turn.from)}`}</Text>
            <Text style={[s.original, textDirection(turn.from)]}>{turn.original}</Text>
            <View style={s.line} />
            <Text style={[s.translated, textDirection(turn.to)]} selectable>{turn.translated}</Text>
            {!!turn.check && (
              <Text style={[s.check, textDirection(turn.from)]} testID="visitor-turn-check">{`${t('means')} ${turn.check}`}</Text>
            )}
            {turn.speak && hasVoice(turn.to) && (
              <Pressable
                style={s.again}
                onPress={() => { primeVoice(); speakTurn(turn, i, true); }}
                disabled={!idle || playing !== null}
                accessibilityRole="button"
              >
                <Ionicons name="volume-high-outline" size={16} color={C.primary} />
                <Text style={s.againText}>{t(playing === i ? 'playing' : 'again')}</Text>
              </Pressable>
            )}
            <ReportAnswer kind="translation" messageId={`turn-${i}`} question={turn.original} answer={turn.translated} token={token} language={turn.to} />
          </View>
        ))}
        {phase === 'working' && (
          <View style={s.working} accessibilityLiveRegion="polite">
            {!!heard && <Text style={[s.original, textDirection(srcLang)]}>{heard}</Text>}
            <Text style={s.workingText}>{t('working')}</Text>
          </View>
        )}
        {!!notice && (
          <View style={s.notice} accessibilityLiveRegion="polite" testID="visitor-notice">
            <Text style={s.noticeText}>{t(notice)}</Text>
            {notice === 'signIn' && <Btn label={t('signInBtn')} icon="log-in-outline" onPress={() => router.push('/login')} />}
          </View>
        )}
        {turns.length > 0 && <Text style={s.aiNote}>{t('aiNote')}</Text>}
      </ScrollView>

      <View style={s.micRow}>
        {isRecording && (
          <Pressable style={s.cancel} onPress={cancelRecording} accessibilityRole="button" accessibilityLabel={t('cancel')}>
            <Ionicons name="close" size={22} color={C.error} />
          </Pressable>
        )}
        <Pressable
          style={[s.mic, isRecording && s.micOn, phase === 'working' && s.micWait]}
          onPress={isRecording ? stopAndProcess : startRecording}
          disabled={phase === 'working'}
          accessibilityRole="button"
          accessibilityLabel={isRecording ? t('listening') : t('tapSpeak', nameOf(srcLang))}
          testID="visitor-mic"
        >
          {phase === 'working'
            ? <ActivityIndicator size="large" color="#fff" />
            : <Ionicons name={isRecording ? 'stop' : 'mic'} size={36} color="#fff" />}
        </Pressable>
        {isRecording && <View style={s.cancelGap} />}
      </View>
      <Text style={s.micHint}>{isRecording ? t('listening') : phase === 'working' ? t('working') : t('tapSpeak', nameOf(srcLang))}</Text>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.background },

  langs: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 52, paddingHorizontal: 16 },
  langsText: { fontSize: 15, fontFamily: 'InterExtraBold', color: C.primary },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingBottom: 12 },
  optionsTitle: { width: '100%', fontFamily: 'InterBold', fontSize: 13, color: C.primary },
  option: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: C.border, backgroundColor: C.surface },
  optionOn: { backgroundColor: C.primary, borderColor: C.primary },
  optionText: { fontSize: 13, fontFamily: 'InterSemiBold', color: C.onSurface },
  optionTextOn: { color: '#fff' },

  modes: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 12 },
  mode: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 48,
    borderRadius: 10, paddingHorizontal: 8, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border,
  },
  modeOn: { backgroundColor: C.primary, borderColor: C.primary },
  modeText: { fontSize: 13, fontFamily: 'InterSemiBold', color: C.onSurfaceSecondary, flexShrink: 1, textAlign: 'center' },
  modeTextOn: { color: '#fff' },

  history: { flex: 1 },
  historyContent: { paddingHorizontal: 16, paddingBottom: 8 },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 10 },
  emptyText: { fontFamily: 'Inter', fontSize: 14, lineHeight: 20, color: C.onSurfaceSecondary, textAlign: 'center' },

  bubble: { borderRadius: 14, padding: 14, marginBottom: 10, width: '88%' },
  bubbleMe: { backgroundColor: C.navySoft, alignSelf: 'flex-end' },
  bubbleOfficer: { backgroundColor: C.navySoft, alignSelf: 'flex-start', borderWidth: 1, borderColor: '#D2E1FD' },
  bubbleLabel: { fontSize: 12, fontFamily: 'InterSemiBold', color: C.onSurfaceSecondary, marginBottom: 4 },
  original: { fontFamily: 'Inter', fontSize: 14, color: C.onSurface, lineHeight: 21 },
  line: { height: 1, backgroundColor: '#D8DFE8', marginVertical: 8 },
  // Large enough for the officer to read from the visitor's hand.
  translated: { fontSize: 17, lineHeight: 26, color: C.primary, fontFamily: 'InterSemiBold' },
  check: { fontFamily: 'Inter', fontSize: 13, lineHeight: 19, color: C.onSurfaceSecondary, marginTop: 6 },
  again: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, alignSelf: 'flex-start' },
  againText: { fontSize: 13, fontFamily: 'InterBold', color: C.primary },

  working: { backgroundColor: C.surface, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: C.border, marginBottom: 10, gap: 6 },
  workingText: { fontFamily: 'Inter', fontSize: 13, color: C.onSurfaceSecondary },
  notice: { backgroundColor: '#FFF4E6', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#FDE68A', marginBottom: 10 },
  noticeText: { fontFamily: 'InterSemiBold', fontSize: 14, lineHeight: 20, color: C.onSurface },
  aiNote: { fontFamily: 'Inter', fontSize: 12, lineHeight: 17, color: C.onSurfaceSecondary, textAlign: 'center', paddingVertical: 4 },

  micRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 12, gap: 20 },
  mic: { width: 80, height: 80, borderRadius: 40, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  micOn: { backgroundColor: C.error },
  micWait: { opacity: 0.6 },
  cancel: { width: 48, height: 48, borderRadius: 24, backgroundColor: C.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: C.error },
  cancelGap: { width: 48 },
  micHint: { fontFamily: 'InterSemiBold', fontSize: 14, color: C.onSurfaceSecondary, textAlign: 'center', paddingHorizontal: 16, paddingBottom: 16 },
});
