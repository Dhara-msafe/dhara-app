/**
 * phraseTrigger.ts — 18 Dec 2026, voice safety.
 *
 * ONE place that decides what happens when the safety phrase is heard, used
 * by the hands-free listener, the Ask mic and typed text alike:
 *   1. stop every listener (the recording needs the microphone)
 *   2. start the Evidence Locker recording quietly (existing safety sequence)
 *   3. send the silent alert to her trusted circle, with her location if it
 *      can be found within ~3 seconds (existing /silent-alert/send)
 *   4. show the strip: "Alert sent to N people · I'm safe · Call 112"
 * Nothing here ever logs or stores the phrase or what she said.
 * Never throws: a failed step is shown on the strip, the rest still runs.
 */
import { triggerSafetySequence } from '../women/safetyTriggerCoordinator';
import type { StartRecordingOutcome } from '../women/EvidenceRecorderProvider';
import { sendAllClear, sendSilentAlert } from '../trustedCircle/api';
import { getStrip, setStrip } from './safetyStrip';
import * as S from './handsFreeState';

export interface PhraseDeps {
  token: string | null;
  isGuest: boolean;
  scope: string;
  startEvidenceRecording: (scope: string) => Promise<StartRecordingOutcome>;
  /** Stop the listeners and wait until the mic is free. */
  quietListening: () => Promise<void> | void;
  /** Her location if it can be had quickly, else null. */
  quickLocation?: () => Promise<{ lat: number; lng: number; accuracy?: number | null } | null>;
}

let inFlight = false;

/** Handle the safety phrase. Safe to call twice: the second call is ignored. */
export async function runSafetyPhrase(d: PhraseDeps): Promise<void> {
  if (inFlight) return;
  inFlight = true;
  S.pause('trigger');
  try {
    setStrip({ status: 'sending', sent: 0, alertAt: null, evidenceStarted: false });
    try { await d.quietListening(); } catch {}

    let evidenceStarted = false;
    try {
      const r = await triggerSafetySequence({ scope: d.scope, startEvidenceRecording: d.startEvidenceRecording });
      evidenceStarted = !!r.evidenceStarted;
    } catch {}

    if (d.isGuest || !d.token) {
      setStrip({ status: 'guest', evidenceStarted });
      return;
    }
    await sendAlert(d.token, d.quickLocation, evidenceStarted);
  } finally {
    S.resume('trigger');
    inFlight = false;
  }
}

async function sendAlert(
  token: string,
  quickLocation: PhraseDeps['quickLocation'],
  evidenceStarted: boolean,
): Promise<void> {
  let loc = null;
  try { loc = quickLocation ? await quickLocation() : null; } catch {}
  try {
    const res = await sendSilentAlert(token, loc);
    setStrip({
      status: res.sent > 0 ? 'sent' : 'nobody',
      sent: res.sent,
      alertAt: new Date().toISOString(),
      evidenceStarted,
    });
  } catch (e: any) {
    // The server allows one alert a minute; a second phrase is "already sent".
    const already = /just sent|too_soon/i.test(String(e?.message || ''));
    setStrip({ status: already ? 'already' : 'failed', evidenceStarted, alertAt: already ? getStrip().alertAt : null });
  }
}

/** "Try again" on the strip after a failed send. */
export async function retryAlert(d: Pick<PhraseDeps, 'token' | 'quickLocation'>): Promise<void> {
  if (!d.token || inFlight) return;
  inFlight = true;
  try {
    const evidenceStarted = getStrip().evidenceStarted;
    setStrip({ status: 'sending' });
    await sendAlert(d.token, d.quickLocation, evidenceStarted);
  } finally { inFlight = false; }
}

/** "I'm safe": tell the same circle it was a false alarm. */
export async function sendImSafe(token: string | null): Promise<void> {
  if (!token) return;
  const at = getStrip().alertAt;
  setStrip({ status: 'clearing' });
  try {
    await sendAllClear(token, at);
    setStrip({ status: 'cleared' });
  } catch {
    setStrip({ status: 'clear_failed' });
  }
}

/** Test helper. */
export function _resetTriggerForTests(): void { inFlight = false; }
