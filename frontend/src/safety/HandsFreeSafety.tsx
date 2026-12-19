/**
 * HandsFreeSafety.tsx — 18 Dec 2026, voice safety.
 *
 * Mounted once at the top of the app (app/_layout.tsx, inside the Evidence
 * recorder and auth providers). Behind EXPO_PUBLIC_VOICE_SAFETY_V1 (default
 * off): with the flag off it renders nothing and changes nothing.
 *
 *  - Keeps the shared listener state in step with the app (foreground only),
 *    her opt-in switch, her safety phrase and the Evidence Locker.
 *  - Listens on every screen while allowed; on hearing the phrase (whole words,
 *    anywhere in a sentence) runs the one shared safety step.
 *  - Shows a small "Listening" sign whenever it is listening, and the strip
 *    "Alert sent to N people · I'm safe · Call 112" after the phrase.
 * "Call 112" opens the phone's dialler with 112 filled in; she presses call.
 * 19 Dec 2026: the Call 112 button is hidden unless
 * EXPO_PUBLIC_VOICE_SAFETY_CALL_112=true (off while testing).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/src/auth';
import { useEvidenceRecorder } from '@/src/women/EvidenceRecorderProvider';
import { getStoredPhrase } from '@/src/women/codePhraseStore';
import { containsCodePhrase, phraseWordCount, MIN_WORDS_FOR_IN_SENTENCE } from '@/src/women/codePhraseMatcher';
import * as S from './handsFreeState';
import { attachListener, pauseAndWait, setListenerLanguage } from './handsFreeListener';
import { getListenPref, onListenPrefChange, onPhraseChange } from './prefs';
import { runSafetyPhrase, retryAlert, sendImSafe } from './phraseTrigger';
import { getStrip, hideStrip, stripActions, stripText, subscribeStrip, STRIP_TTL_MS, type StripState } from './safetyStrip';

/** Her location if the phone already allows it and it comes within ~3 s. */
export async function quickLocation(): Promise<{ lat: number; lng: number; accuracy?: number | null } | null> {
  try {
    const perm = await Location.getForegroundPermissionsAsync();
    if (!perm?.granted) return null;   // never prompt during an emergency
    const timeout = new Promise<null>((r) => setTimeout(() => r(null), 3000));
    const pos: any = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null),
      timeout,
    ]) || await Location.getLastKnownPositionAsync().catch(() => null);
    if (!pos?.coords) return null;
    return { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy ?? null };
  } catch {
    return null;
  }
}

export function HandsFreeSafety() {
  if (!S.VOICE_SAFETY_ENABLED) return null;
  return <HandsFreeSafetyInner />;
}

function HandsFreeSafetyInner() {
  const { token, user, language } = useAuth();
  const { recordingOwner, startTriggerRecording } = useEvidenceRecorder();
  const insets = useSafeAreaInsets();
  const scope = user?.id || 'device';
  const phraseRef = useRef<string>('');
  const [status, setStatus] = useState<S.ListenStatus>(S.getStatus());
  const [strip, setStripState] = useState<StripState>(getStrip());
  const [confirmSafe, setConfirmSafe] = useState(false);

  // Shared state → this component.
  useEffect(() => S.subscribe(setStatus), []);
  useEffect(() => subscribeStrip((s) => { setStripState(s); setConfirmSafe(false); }), []);

  // Foreground only: stop the moment the app goes to the background or locks.
  useEffect(() => {
    S.setInputs({ appActive: AppState.currentState === 'active' });
    const sub = AppState.addEventListener('change', (st) => S.setInputs({ appActive: st === 'active' }));
    return () => sub.remove();
  }, []);

  // Her phrase (2+ words needed for hands-free) and her opt-in switch.
  const refreshPhrase = useCallback(async () => {
    let p = '';
    try { p = (await getStoredPhrase()) || ''; } catch {}
    phraseRef.current = p;
    S.setInputs({ phraseReady: phraseWordCount(p) >= MIN_WORDS_FOR_IN_SENTENCE });
  }, []);
  useEffect(() => {
    let alive = true;
    void refreshPhrase();
    getListenPref(scope).then((on) => { if (alive) S.setInputs({ optedIn: on }); });
    const a = onListenPrefChange((on) => S.setInputs({ optedIn: on }));
    const b = onPhraseChange(() => { void refreshPhrase(); });
    return () => { alive = false; a(); b(); };
  }, [scope, refreshPhrase]);
  useEffect(() => { if (status === 'paused' || status === 'listening') void refreshPhrase(); }, [status, refreshPhrase]);

  // The Evidence Locker owns the mic while it records.
  useEffect(() => {
    if (recordingOwner) S.pause('evidence'); else S.resume('evidence');
  }, [recordingOwner]);

  // The one safety step, shared with Ask (see useSafetyPhraseRunner).
  const onHeard = useCallback((text: string) => {
    if (!phraseRef.current || !containsCodePhrase(text, phraseRef.current)) return;
    void runSafetyPhrase({
      token, isGuest: !!user?.is_guest, scope,
      startEvidenceRecording: startTriggerRecording,
      quietListening: () => pauseAndWait('trigger'),
      quickLocation,
    });
  }, [token, user?.is_guest, scope, startTriggerRecording]);

  const onHeardRef = useRef(onHeard);
  onHeardRef.current = onHeard;
  // 19 Dec 2026: language is { code, name, ... }; the recogniser needs the code
  // (passing the object threw inside start(), so hands-free never started).
  useEffect(() => attachListener((t) => onHeardRef.current(t), language?.code || null), []);
  useEffect(() => { setListenerLanguage(language?.code || null); }, [language?.code]);

  // The strip hides itself after 30 minutes.
  useEffect(() => {
    if (strip.status === 'hidden') return;
    const left = Math.max(1000, strip.shownAt + STRIP_TTL_MS - Date.now());
    const t = setTimeout(hideStrip, left);
    return () => clearTimeout(t);
  }, [strip.status, strip.shownAt]);

  const acts = stripActions(strip);
  const call112 = () => { Linking.openURL('tel:112').catch(() => {}); };
  const onSafe = () => {
    if (!confirmSafe) { setConfirmSafe(true); return; }
    setConfirmSafe(false);
    void sendImSafe(token);
  };

  return (
    <>
      {status === 'listening' && (
        <View pointerEvents="none" style={[styles.dot, { top: insets.top + 6 }]}
          accessibilityLabel="Listening for your safety phrase" accessibilityRole="image" testID="voice-safety-listening">
          <Ionicons name="mic" size={11} color="#fff" />
        </View>
      )}
      {strip.status !== 'hidden' && (
        <View style={[styles.strip, { top: insets.top + 4 }]} testID="voice-safety-strip" accessibilityLiveRegion="polite">
          <Text style={styles.text} numberOfLines={2}>{stripText(strip)}</Text>
          <View style={styles.row}>
            {acts.safe && (
              <Pressable onPress={onSafe} style={styles.btn} accessibilityRole="button" testID="voice-safety-safe"
                accessibilityLabel={confirmSafe ? "Tap again to tell your circle you are safe" : "I'm safe"}>
                <Text style={styles.btnTxt}>{confirmSafe ? 'Tap again to confirm' : "I'm safe"}</Text>
              </Pressable>
            )}
            {acts.retry && (
              <Pressable onPress={() => { void retryAlert({ token, quickLocation }); }} style={styles.btn}
                accessibilityRole="button" testID="voice-safety-retry" accessibilityLabel="Try sending the alert again">
                <Text style={styles.btnTxt}>Try again</Text>
              </Pressable>
            )}
            {acts.call112 && S.VOICE_SAFETY_CALL_112 && (
              <Pressable onPress={call112} style={[styles.btn, styles.call]} accessibilityRole="button"
                testID="voice-safety-112" accessibilityLabel="Call 112">
                <Text style={[styles.btnTxt, styles.callTxt]}>Call 112</Text>
              </Pressable>
            )}
            <Pressable onPress={hideStrip} style={styles.close} accessibilityRole="button"
              testID="voice-safety-close" accessibilityLabel="Hide this message">
              <Ionicons name="close" size={16} color="#fff" />
            </Pressable>
          </View>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  dot: {
    position: 'absolute', right: 10, zIndex: 50, width: 20, height: 20, borderRadius: 10,
    backgroundColor: 'rgba(16,36,64,0.75)', alignItems: 'center', justifyContent: 'center',
  },
  strip: {
    position: 'absolute', left: 8, right: 8, zIndex: 60, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 12,
    backgroundColor: 'rgba(16,36,64,0.94)', gap: 6,
    ...(Platform.OS === 'web' ? {} : { elevation: 6 }),
  },
  text: { color: '#fff', fontSize: 14, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  btn: { minHeight: 36, paddingHorizontal: 12, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.16)', justifyContent: 'center' },
  btnTxt: { color: '#fff', fontSize: 13, fontWeight: '700' },
  call: { backgroundColor: '#fff' },
  callTxt: { color: '#102440' },
  close: { marginLeft: 'auto', minWidth: 36, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
});
