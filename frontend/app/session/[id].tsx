import { useEffect, useState, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, Platform } from 'react-native';
import { continueInAsk } from '@/src/chat/continuedChat';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { createAudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
// 26 Nov (Vivek): expo-file-system 58 made write/writeBytes run in the background
// (they return a Promise). The *Sync forms keep the SDK 55 behaviour: the file is
// fully written before the next line runs (player / share / close / offset).
import { useAuth, API_BASE } from '@/src/auth';
import { theme } from '@/src/theme';
import { ReportAnswer } from '@/src/chat/ReportAnswer';
import { canSpeakNow, noteSpeakIntent } from '@/src/voice/speechGate';
import { focusRingStyle } from '@/src/a11yFocus';

type Msg = { id: string; role: string; content: string };
type Session = { id: string; title: string; language: string };

export default function SessionView() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { token, language } = useAuth();
  const [session, setSession] = useState<Session | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [loading, setLoading] = useState(true);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  // Holds whatever is currently playing (native expo-audio player + its
  // temp file, or a web HTMLAudioElement) so a second tap can stop it.
  const stopCurrentRef = useRef<(() => void) | null>(null);

  const stopSpeaking = useCallback(() => {
    try { stopCurrentRef.current?.(); } catch {}
    stopCurrentRef.current = null;
    setSpeakingId(null);
  }, []);

  useEffect(() => {
    (async () => {
      if (!token || !id) return;
      try {
        const r = await fetch(`${API_BASE}/api/chat/sessions/${id}/messages`, { headers: { Authorization: `Bearer ${token}` } });
        const data = await r.json();
        if (!r.ok || !Array.isArray(data.messages)) return;
        setSession(data.session);
        setMessages(data.messages.filter((m: any) => m?.content?.trim())); // failed answers were saved empty
      } catch {}
      finally { setLoading(false); }
    })();
    return () => { stopSpeaking(); };
  }, [id, token, stopSpeaking]);

  // Cloud TTS (/api/voice/tts, Emergent-managed OpenAI TTS) — plays via
  // expo-audio on native (writes the returned mp3 to a cache file first)
  // and HTMLAudioElement on web. Tapping the same message's speaker icon
  // again stops playback.
  const speak = useCallback(async (mid: string, text: string) => {
    if (speakingId === mid) { stopSpeaking(); return; }
    stopSpeaking();
    // Talk to DHARA speech gate (inert when voice-companion flag is OFF).
    noteSpeakIntent();
    if (!canSpeakNow()) return;
    setSpeakingId(mid);
    try {
      // B-94/B-79: this replays an answer from a PAST session -- it was
      // already a paid chat turn when it was first asked, and re-listening
      // to it later isn't a new legal answer, so it must never be metered
      // again. free_reason is read against a small explicit allow-list
      // server-side, so this can't be used to get a live answer for free.
      const res = await fetch(`${API_BASE}/api/voice/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ text, language: language?.code || 'en', voice: 'alloy', free_reason: 'replay' }),
      });
      if (!res.ok) throw new Error('TTS failed');

      if (Platform.OS === 'web') {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new (window as any).Audio(url);
        const finish = () => { URL.revokeObjectURL(url); setSpeakingId((cur) => (cur === mid ? null : cur)); };
        audio.onended = finish;
        audio.onerror = finish;
        stopCurrentRef.current = () => { try { audio.pause(); } catch {} finish(); };
        await audio.play();
        return;
      }

      // Native: write the mp3 bytes to a cache file, then play with expo-audio.
      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      const CHUNK = 0x8000;
      for (let i = 0; i < bytes.length; i += CHUNK) {
        binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
      }
      const base64 = (globalThis as any).btoa ? (globalThis as any).btoa(binary) : Buffer.from(binary, 'binary').toString('base64');
      const file = new File(Paths.cache, `dhara-session-tts-${Date.now()}.mp3`);
      try { if (file.exists) file.delete(); } catch {}
      file.create();
      file.writeSync(base64, { encoding: 'base64' } as any);

      const player = createAudioPlayer({ uri: file.uri });
      const finish = () => { try { player.remove(); } catch {} try { file.delete(); } catch {} setSpeakingId((cur) => (cur === mid ? null : cur)); };
      const sub = player.addListener('playbackStatusUpdate', (status: any) => {
        if (status?.didJustFinish) { try { sub.remove(); } catch {} finish(); }
      });
      stopCurrentRef.current = () => { try { sub.remove(); } catch {} try { player.pause(); } catch {} finish(); };
      player.play();
    } catch {
      setSpeakingId((cur) => (cur === mid ? null : cur));
    }
  }, [speakingId, language, token, stopSpeaking]);

  return (
    <SafeAreaView style={styles.safe} edges={[]} testID="session-view">
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} testID="back-btn" hitSlop={10}>
          <Ionicons name="chevron-back" size={24} color={theme.colors.brand} />
        </Pressable>
        <Text style={styles.title} numberOfLines={1}>{session?.title || 'Conversation'}</Text>
        <View style={{ width: 26 }} />
      </View>
      {loading ? (
        <View style={styles.center}><ActivityIndicator color={theme.colors.brand} /></View>
      ) : !session ? (
        <View style={styles.center} testID="session-not-found"><Text style={styles.missing}>This chat could not be found.</Text></View>
      ) : (
        <ScrollView contentContainerStyle={styles.scroll}>
          {messages.map((m, i) => (
            <View key={m.id} style={[styles.msg, m.role === 'user' ? styles.userMsg : styles.aiMsg]}>
              <View style={styles.msgHeader}>
                <Text style={[styles.msgRole, m.role === 'user' ? styles.userRole : styles.aiRole]}>
                  {m.role === 'user' ? 'You' : 'Dhara'}
                </Text>
                {m.role === 'assistant' && (
                  // B-95: speaker/listen icon had no accessible label -- a
                  // screen-reader user heard nothing identifying this
                  // control at all. Label reflects state so it also
                  // announces what tapping it will do next.
                  <Pressable
                    onPress={() => speak(m.id, m.content)}
                    hitSlop={10}
                    testID={`speak-${m.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={speakingId === m.id ? 'Stop reading answer aloud' : 'Listen to this answer'}
                  >
                    <Ionicons name={speakingId === m.id ? 'stop-circle' : 'volume-high-outline'} size={22} color={theme.colors.brand} />
                  </Pressable>
                )}
              </View>
              <Text style={[styles.msgText, m.role === 'user' ? styles.userText : styles.aiText]}>{m.content}</Text>
              {m.role === 'assistant' && (
                <ReportAnswer
                  messageId={m.id}
                  answer={m.content}
                  question={messages.slice(0, i).reverse().find((x) => x.role === 'user')?.content}
                  sessionId={id}
                  token={token}
                  language={language?.code || 'en'}
                />
              )}
            </View>
          ))}
        </ScrollView>
      )}
      {/* 30 Dec 2026 (QA report): an old chat could be read but not continued. */}
      {!loading && !!session && messages.length > 0 && (
        <View style={styles.footer}>
          <Pressable
            testID="continue-chat"
            accessibilityRole="button"
            accessibilityLabel="Continue this chat"
            style={(s) => [styles.continueBtn, s.pressed && { opacity: 0.8 }, focusRingStyle(s)]}
            onPress={() => {
              stopSpeaking();
              continueInAsk(id, messages);
              // Back to the Ask screen already open below; navigate() would open a second one.
              router.dismissTo('/(tabs)');
            }}
          >
            <Ionicons name="chatbubble-ellipses-outline" size={20} color={theme.colors.onBrandPrimary} />
            <Text style={styles.continueText}>Continue this chat</Text>
          </Pressable>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.surface },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: theme.spacing.lg, borderBottomWidth: 1, borderBottomColor: theme.colors.divider },
  title: { flex: 1, textAlign: 'center', fontFamily: theme.fonts.display, fontSize: 15, color: theme.colors.brand, fontWeight: '700', marginHorizontal: theme.spacing.md },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  missing: { fontFamily: theme.fonts.body, fontSize: 14, color: theme.colors.muted, textAlign: 'center', padding: theme.spacing.lg },
  scroll: { padding: theme.spacing.lg, paddingBottom: theme.spacing.xxl },
  msg: { marginBottom: theme.spacing.lg, borderRadius: theme.radius.lg, padding: theme.spacing.lg },
  userMsg: { backgroundColor: theme.colors.brand, alignSelf: 'flex-end', maxWidth: '90%', borderBottomRightRadius: 4 },
  aiMsg: { backgroundColor: theme.colors.surfaceSecondary, alignSelf: 'flex-start', maxWidth: '100%', borderBottomLeftRadius: 4, borderWidth: 1, borderColor: theme.colors.border },
  msgHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: theme.spacing.xs, alignItems: 'center' },
  msgRole: { fontSize: 12, fontFamily: 'InterBold'},
  userRole: { color: theme.colors.brandSecondary },
  aiRole: { color: theme.colors.brand },
  msgText: { fontSize: 13, lineHeight: 19 },
  userText: { color: theme.colors.onBrandPrimary },
  aiText: { color: theme.colors.onSurface },
  footer: { padding: theme.spacing.lg, borderTopWidth: 1, borderTopColor: theme.colors.divider, backgroundColor: theme.colors.surface },
  continueBtn: { minHeight: 52, borderRadius: theme.radius.lg, backgroundColor: theme.colors.brand, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: theme.spacing.lg },
  continueText: { flexShrink: 1, fontSize: 16, fontFamily: 'InterBold', color: theme.colors.onBrandPrimary, textAlign: 'center' },
});
