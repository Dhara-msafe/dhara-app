/**
 * handsFreeState.ts — 18 Dec 2026, voice safety.
 *
 * Pure, dependency-free state for the hands-free safety-phrase listener, so it
 * can be unit-tested in Node and shared by the listener, the Ask screen and the
 * "Listening" sign.
 *
 * The listener may only listen when EVERY condition holds:
 *   - the feature flag is on and the user switched it on (opt-in, default off)
 *   - a safety phrase of 2+ words is set
 *   - the app is in the foreground (never in the background or locked)
 *   - nobody else needs the microphone right now (pause reasons, below)
 *
 * Pause reasons are counted by name, so two parts of the app can pause it at
 * the same time and it only resumes when both have let go:
 *   'ask-mic'   the Ask screen is recording a voice question (that path checks
 *               the phrase itself, so the phrase is never missed)
 *   'tts'       DHARA is reading an answer aloud (do not hear our own voice)
 *   'evidence'  the Evidence Locker is recording (it owns the mic)
 *   'trigger'   a phrase was just handled; the recording takes the mic
 */

export const VOICE_SAFETY_ENABLED = process.env.EXPO_PUBLIC_VOICE_SAFETY_V1 === 'true';

/**
 * 19 Dec 2026 (Callistus): no "Call 112" button while we test. The phrase
 * still records evidence and alerts her circle; only the 112 button on the
 * strip is hidden. Turn on (EXPO_PUBLIC_VOICE_SAFETY_CALL_112=true) for the
 * live app. Nothing in voice safety ever dials by itself.
 */
export const VOICE_SAFETY_CALL_112 = process.env.EXPO_PUBLIC_VOICE_SAFETY_CALL_112 === 'true';

export type PauseReason = 'ask-mic' | 'tts' | 'evidence' | 'trigger';
export type ListenStatus = 'off' | 'paused' | 'listening' | 'unavailable';

export interface HandsFreeInputs {
  flagOn: boolean;
  optedIn: boolean;
  phraseReady: boolean;   // a 2+ word safety phrase is set
  appActive: boolean;
  pauses: ReadonlySet<PauseReason>;
  available: boolean;     // the phone has a speech recogniser and mic permission
}

/** The one rule for whether the listener should hold the microphone. */
export function decideStatus(i: HandsFreeInputs): ListenStatus {
  if (!i.flagOn || !i.optedIn || !i.phraseReady) return 'off';
  if (!i.available) return 'unavailable';
  if (!i.appActive || i.pauses.size > 0) return 'paused';
  return 'listening';
}

// ── Shared store (one per app) ────────────────────────────────────────────────

type Listener = (s: ListenStatus) => void;

let inputs: HandsFreeInputs = {
  flagOn: VOICE_SAFETY_ENABLED,
  optedIn: false,
  phraseReady: false,
  appActive: true,
  pauses: new Set<PauseReason>(),
  available: true,
};
let status: ListenStatus = decideStatus(inputs);
const listeners = new Set<Listener>();

function recompute(): void {
  const next = decideStatus(inputs);
  if (next === status) return;
  status = next;
  listeners.forEach((fn) => { try { fn(status); } catch {} });
}

export function getStatus(): ListenStatus { return status; }
export function getInputs(): Readonly<HandsFreeInputs> { return inputs; }

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function setInputs(patch: Partial<Omit<HandsFreeInputs, 'pauses'>>): void {
  inputs = { ...inputs, ...patch };
  recompute();
}

export function pause(reason: PauseReason): void {
  if (inputs.pauses.has(reason)) return;
  const next = new Set(inputs.pauses); next.add(reason);
  inputs = { ...inputs, pauses: next };
  recompute();
}

export function resume(reason: PauseReason): void {
  if (!inputs.pauses.has(reason)) return;
  const next = new Set(inputs.pauses); next.delete(reason);
  inputs = { ...inputs, pauses: next };
  recompute();
}

/** Test helper: back to a clean store. */
export function _resetForTests(flagOn = true): void {
  inputs = { flagOn, optedIn: false, phraseReady: false, appActive: true, pauses: new Set(), available: true };
  status = decideStatus(inputs);
  listeners.clear();
}
