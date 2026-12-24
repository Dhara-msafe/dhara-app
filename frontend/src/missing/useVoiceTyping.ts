/**
 * Speak instead of typing: tap the microphone, talk, tap again.
 *
 * The recording goes to our server only to become words (the same route the
 * Ask screen uses) and the words are added to the box. One recorder is shared
 * by every box on the screen, and it stops when the screen is left.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { API_BASE } from '../auth';
import { claimMic, MIC_BUSY_MESSAGE, withMicLease, type MicLease } from '../voice/micArbiterGuard';
import { sttErrorToMessage, whisperTranscribeFile } from '../voice/stt';

const MAX_SECONDS = 90;
const NO_MIC = 'The microphone is not available. Allow it in your settings, or type instead.';

export type VoiceTyping = {
  /** Which box is listening, and which one is being turned into words. */
  listening: string | null; working: string | null; notice: string;
  toggle: (key: string, onText: (text: string) => void) => void;
};

export function useVoiceTyping(token: string | null | undefined, langCode: string): VoiceTyping {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [listening, setListening] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const session = useRef<{ key: string; onText: (t: string) => void; lease: MicLease; stop: () => Promise<string | null> } | null>(null);
  const starting = useRef(false);
  const alive = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  /** Stops the microphone and hands back where the recording is. */
  const end = useCallback(async () => {
    const s = session.current;
    session.current = null;
    clearTimeout(timer.current);
    setListening(null);
    if (!s) return null;
    let uri: string | null = null;
    try { uri = await s.stop(); } catch { uri = null; } finally { s.lease.release(); }
    return { ...s, uri };
  }, []);

  const finish = useCallback(async () => {
    const done = await end();
    if (!done) return;
    setWorking(done.key);
    try {
      if (!token) throw new Error('__session_expired__');
      const result = await whisperTranscribeFile(API_BASE, token, done.uri ?? '', langCode);
      const words = result?.text?.trim();
      if (words && alive.current) done.onText(words);
    } catch (e) { if (alive.current) setNotice(sttErrorToMessage(e)); }
    finally {
      if (Platform.OS === 'web' && done.uri) URL.revokeObjectURL(done.uri);
      setWorking(null);
    }
  }, [end, langCode, token]);

  const begin = useCallback(async (key: string, onText: (t: string) => void) => {
    const preempt = () => { void end(); };
    if (Platform.OS === 'web') {
      const stream: MediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const off = () => stream.getTracks().forEach((t) => t.stop());
      const lease = claimMic('missing_mic', preempt);
      if (!lease.ok) { off(); setNotice(MIC_BUSY_MESSAGE); return; }
      try {
        // iPhone Safari records mp4, the others webm.
        const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
        const mr = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
        const chunks: Blob[] = [];
        mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        mr.start();
        session.current = { key, onText, lease, stop: () => new Promise((resolve) => {
          mr.onstop = () => { off(); resolve(chunks.length ? URL.createObjectURL(new Blob(chunks, { type: mr.mimeType || mimeType || 'audio/webm' })) : null); };
          if (mr.state === 'inactive') { off(); resolve(null); } else mr.stop();
        }) };
      } catch (e) { off(); lease.release(); throw e; }
    } else {
      let permission = await AudioModule.getRecordingPermissionsAsync();
      if (!permission.granted) permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) { setNotice(NO_MIC); return; }
      const claim = await withMicLease('missing_mic', preempt, async () => {
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        recorder.record();
      });
      if (!claim.ok) { setNotice(MIC_BUSY_MESSAGE); return; }
      session.current = { key, onText, lease: claim.lease, stop: async () => {
        await recorder.stop();
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
        return recorder.uri;
      } };
    }
    // The screen may have been left while the permission question was open.
    if (!alive.current) { await end(); return; }
    setListening(key);
    timer.current = setTimeout(() => { void finish(); }, MAX_SECONDS * 1000);
  }, [end, finish, recorder]);

  const toggle = useCallback((key: string, onText: (t: string) => void) => {
    if (starting.current || working) return;
    setNotice('');
    // One box at a time: a tap anywhere ends the recording that is running.
    if (session.current) { void finish(); return; }
    starting.current = true;
    begin(key, onText).catch(() => setNotice(NO_MIC)).finally(() => { starting.current = false; });
  }, [begin, finish, working]);

  useFocusEffect(useCallback(() => {
    alive.current = true;
    return () => { alive.current = false; void end(); };
  }, [end]));
  useEffect(() => () => { alive.current = false; }, []);

  return { listening, working, notice, toggle };
}
