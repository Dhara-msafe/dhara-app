/**
 * EvidenceRecorderProvider.tsx — Item A
 *
 * Holds the single useAudioRecorder instance for evidence recording, mounted
 * at the root layout level so recording survives navigation. This decouples
 * the recorder lifecycle from the evidence-locker.tsx screen component so the
 * Safety Trigger Coordinator can start recording even when the locker is not
 * open.
 *
 * ARCHITECTURE RULES:
 *   — Do NOT put useAudioRecorder in Zustand (violates React hooks rules).
 *   — This provider is the single owner of the evidence recorder.
 *   — EvidenceLocker screen gets the recorder via useEvidenceRecorder().
 *   — SafetyTriggerCoordinator calls startTriggerRecording() from context.
 *
 * RecordingOwner tracks who started the current session:
 *   'locker'  = started from EvidenceLocker screen (user-initiated)
 *   'trigger' = started by SafetyTriggerCoordinator (phrase-detected)
 *   null      = idle
 *
 * PRIVACY CONTRACT: No audio data leaves the device. All saves use
 * evidenceStore.ts (AES-256 per item).
 */
import React, {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
} from 'react';
import { Platform } from 'react-native';
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { claimMic, type MicLease } from '@/src/voice/micArbiterGuard';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PLAYBACK_AUDIO_MODE } from '../media/playbackAudioMode';
import { saveRecording, discardTemporaryRecording, type RecordingItem } from './evidenceStore';

/** What stopping a code-phrase recording gives back: the saved item lets the
 * screen seal it (fingerprint + server time) without network code here. */
export type TriggerStopResult = { saved: boolean; item?: RecordingItem; scope?: string };
import { markPendingTemp, clearPendingTemp } from './evidencePendingTemp';

type RecordingOwner = 'locker' | 'trigger' | null;

const RECORDER_OPTIONS = { ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true };

/** Why startTriggerRecording() did not start a recording. Lets callers show
 * the correct message instead of always assuming a permission problem. */
export type StartRecordingFailureReason = 'already_recording' | 'permission_denied' | 'error';

export interface StartRecordingOutcome {
  started: boolean;
  /** Present only when started is false. */
  reason?: StartRecordingFailureReason;
}

export interface EvidenceRecorderContextValue {
  /** The shared AudioRecorder instance (pass to recorder.* calls). */
  recorder: ReturnType<typeof useAudioRecorder>;
  /** Live recorder state polled at 120 ms (isRecording, durationMillis, …). */
  recorderState: ReturnType<typeof useAudioRecorderState>;
  /** Who started the current recording session. */
  recordingOwner: RecordingOwner;
  /**
   * Start evidence recording on behalf of the safety trigger.
   * Resolves { started: true } if recording started successfully, or
   * { started: false, reason } naming why — already recording (locker or a
   * prior trigger owns the session), microphone permission denied, or an
   * unexpected error — so the caller can show the right message instead of
   * always assuming a permission problem.
   */
  startTriggerRecording: (scope: string) => Promise<StartRecordingOutcome>;
  /**
   * Stop a trigger-owned (code phrase) recording, SAVE it into the Evidence
   * Locker and free the mic. Resolves { saved } (false if nothing was
   * running or the save failed; a failed save stays pending and is
   * recovered the next time the locker opens).
   */
  stopTriggerRecording: () => Promise<TriggerStopResult>;
  /**
   * EvidenceLocker claims recorder ownership before it starts recording.
   * Returns false when the trigger already owns the session — locker should
   * show the in-progress recording status rather than start a new one.
   */
  claimForLocker: () => boolean;
  /** EvidenceLocker releases its claim (called in cancel / cleanup). */
  releaseLockerClaim: () => void;
  /**
   * Stable ref-based getter — reads ownerRef.current without causing a
   * re-render.  Use inside cancel/save deps instead of recordingOwner state
   * so that ownership transitions never re-create those callbacks and never
   * re-run useFocusEffect (fix d).
   */
  getOwner: () => RecordingOwner;
}

const EvidenceRecorderContext = createContext<EvidenceRecorderContextValue | null>(null);

export function EvidenceRecorderProvider({ children }: { children: React.ReactNode }) {
  // 17 Dec 2026: metering on so the locker can show live sound bars;
  // state polled every 120 ms so the bars move smoothly.
  const recorder      = useAudioRecorder(RECORDER_OPTIONS);
  const recorderState = useAudioRecorderState(recorder, 120);

  const ownerRef = useRef<RecordingOwner>(null);
  const [recordingOwner, setRecordingOwner] = useState<RecordingOwner>(null);

  // Global single-owner mic arbiter lease ('evidence_locker'). Noop when flag OFF.
  const arbiterLeaseRef = useRef<MicLease | null>(null);
  const claimArbiter = useCallback(() => {
    if (arbiterLeaseRef.current?.ok) return; // already holding
    arbiterLeaseRef.current = claimMic('evidence_locker'); // always wins; preempts others
  }, []);
  const releaseArbiter = useCallback(() => {
    arbiterLeaseRef.current?.release();
    arbiterLeaseRef.current = null;
  }, []);

  const setOwner = useCallback((o: RecordingOwner) => {
    ownerRef.current = o;
    setRecordingOwner(o);
  }, []);

  // ── Safety Trigger path ────────────────────────────────────────────────────
  // Scope (account) the running code-phrase recording belongs to.
  const triggerScopeRef = useRef<string>('device');
  const startTriggerRecording = useCallback(async (_scope: string): Promise<StartRecordingOutcome> => {
    // Never interrupt an in-progress session (locker or trigger).
    if (ownerRef.current !== null) return { started: false, reason: 'already_recording' };
    try {
      let perm = await AudioModule.getRecordingPermissionsAsync();
      if (!perm.granted) {
        perm = await AudioModule.requestRecordingPermissionsAsync();
      }
      if (!perm.granted) return { started: false, reason: 'permission_denied' };

      if (Platform.OS !== 'web') {
        await setAudioModeAsync({
          allowsRecording: true,
          playsInSilentMode: true,
          shouldPlayInBackground: false,
        });
      }
      await recorder.prepareToRecordAsync();
      claimArbiter(); // Evidence Locker takes the shared mic (preempts any other owner)
      await recorder.record();
      triggerScopeRef.current = _scope || 'device';
      setOwner('trigger');
      // Crash safety: if the app is killed mid-recording, the locker recovers
      // this file the next time it opens.
      if (recorder.uri) void markPendingTemp(AsyncStorage, triggerScopeRef.current, recorder.uri).catch(() => {});
      return { started: true };
    } catch {
      releaseArbiter();
      return { started: false, reason: 'error' };
    }
  }, [recorder, setOwner, claimArbiter, releaseArbiter]);

  const stopTriggerRecording = useCallback(async (): Promise<TriggerStopResult> => {
    if (ownerRef.current !== 'trigger') return { saved: false };
    setOwner(null);
    try { await recorder.stop(); } catch {}
    // 17 Dec 2026: this used to only stop, so every code-phrase recording was
    // lost. Save it into the locker, then free the mic.
    const uri = recorder.uri;
    const scope = triggerScopeRef.current;
    let saved = false;
    let item: RecordingItem | undefined;
    if (uri) {
      try {
        item = await saveRecording(scope, uri);
        saved = true;
        await clearPendingTemp(AsyncStorage, scope, uri).catch(() => {});
        discardTemporaryRecording(uri);
      } catch { /* stays pending; the locker recovers it on next open */ }
    }
    releaseArbiter();
    if (Platform.OS !== 'web') {
      try { await setAudioModeAsync(PLAYBACK_AUDIO_MODE); } catch {}
    }
    // Async audit log — import lazily to avoid circular deps
    import('./privacyAuditLog').then(m => m.appendAuditEntry('EVIDENCE_STOPPED')).catch(() => {});
    // The caller seals it (fingerprint + time, evidenceProof.ts): no network here.
    return { saved, item, scope };
  }, [recorder, setOwner, releaseArbiter]);

  // ── EvidenceLocker path ────────────────────────────────────────────────────
  const claimForLocker = useCallback((): boolean => {
    if (ownerRef.current === 'trigger') return false; // trigger owns it
    claimArbiter(); // Evidence Locker takes the shared mic (preempts any other owner)
    setOwner('locker');
    return true;
  }, [setOwner, claimArbiter]);

  const releaseLockerClaim = useCallback(() => {
    if (ownerRef.current === 'locker') { setOwner(null); releaseArbiter(); }
  }, [setOwner, releaseArbiter]);

  // FIX (d): stable getter so callers never need recordingOwner state in deps.
  const getOwner = useCallback((): RecordingOwner => ownerRef.current, []);

  return (
    <EvidenceRecorderContext.Provider
      value={{
        recorder,
        recorderState,
        recordingOwner,
        startTriggerRecording,
        stopTriggerRecording,
        claimForLocker,
        releaseLockerClaim,
        getOwner,
      }}
    >
      {children}
    </EvidenceRecorderContext.Provider>
  );
}

/**
 * Consume the shared evidence recorder.
 * Must be rendered inside <EvidenceRecorderProvider>.
 */
export function useEvidenceRecorder(): EvidenceRecorderContextValue {
  const ctx = useContext(EvidenceRecorderContext);
  if (!ctx) {
    throw new Error('useEvidenceRecorder must be called inside <EvidenceRecorderProvider>');
  }
  return ctx;
}