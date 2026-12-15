/**
 * Family Journey — exact contact-facing wording, Phase 1.
 *
 * These strings are what a contact WOULD receive in a later phase. In Phase 1
 * they are only ever rendered on the student's own device, under the
 * PREVIEW_LABEL. Do not soften, dramatise, or add safety/danger language.
 */
import type { Journey, JourneyContact } from './store';
import { FJ_SEND_ENABLED } from './flags';

/** Must appear, visually distinct, on every contact-facing preview. */
export const PREVIEW_LABEL = 'Preview — nothing has been sent.';

/** Phase 2 delivery truth: DHARA never sends anything by itself. */
export const SEND_LABEL = 'Your SMS app opens with this text — you press Send.';

export type PreviewMode = 'arrival' | 'missedCheckin' | 'helpRequest';

export const MODE_META: Record<PreviewMode, { title: string; short: string; note: string }> = {
  arrival: {
    title: 'Arrival notification',
    short: 'Arrival',
    note: 'This contact would be told only when you confirm you have arrived.',
  },
  missedCheckin: {
    title: 'Late / missed check-in notification',
    short: 'Missed check-in',
    note: 'Fixed, neutral wording only. It never says whether you are safe or at risk.',
  },
  helpRequest: {
    title: 'Student-initiated help request',
    short: 'Help request',
    note: 'Only ever sent when you choose to send it. Never automatic.',
  },
};

function place(j: Journey) {
  return j.destination?.trim() || 'the destination you set';
}

/** Phase-2 notes — truthful about who presses Send. */
const SEND_NOTES: Record<PreviewMode, string> = {
  arrival: 'Only when you confirm you have arrived, and only after you press Send in your SMS app.',
  missedCheckin: 'Fixed, neutral wording only. It never says whether you are safe or at risk, and it is never sent automatically.',
  helpRequest: 'Only ever sent when you choose to send it. Never automatic.',
};

/** 16 Dec 2026: real alerts through DHARA (app notification, WhatsApp, email). */
const LIVE_NOTES: Record<PreviewMode, string> = {
  arrival: 'Told when you tap "I\'ve arrived".',
  missedCheckin: 'Told only if you miss a check-in. You get a reminder 5 minutes before.',
  helpRequest: 'Told only when you tap "Ask for help". Never automatic.',
};

/** The note shown under each permission switch. */
export function modeNote(mode: PreviewMode): string {
  return LIVE_NOTES[mode];
}

/** The exact SMS text sent from the student's own number. First person,
 *  because the message leaves the student's phone, not a DHARA server. */
export function smsBody(mode: PreviewMode, j: Journey): string {
  const p = place(j);
  const sig = '\n\n(Sent by me from the DHARA app.)';
  switch (mode) {
    case 'arrival':
      return `I've arrived at ${p}.${sig}`;
    case 'missedCheckin':
      return `My check-in for the journey to ${p} is late. This message does not say whether I am safe or at risk — please call me to check.${sig}`;
    case 'helpRequest':
      return `I'm asking for help during my journey to ${p}. Please call me.${sig}`;
  }
}

/** Headline + body a contact would see, worded exactly as it would be for real.
 *  With Phase 2 on, the body IS the exact SMS text, so a preview can never
 *  differ from what the contact actually receives. */
export function buildPreview(
  mode: PreviewMode,
  j: Journey,
  ownerName: string,
): { heading: string; body: string } {
  // 16 Dec 2026: the same words as the app notification DHARA sends
  // (backend journey_router._family_push_text). WhatsApp/email say the same.
  const who = (ownerName?.trim() || 'Your contact').split(/\s+/)[0];
  switch (mode) {
    case 'arrival':
      return { heading: `✅ ${who} reached ${place(j)}`, body: `She arrived at ${j.arriveAt || 'the time you tap I\'ve arrived'}.` };
    case 'missedCheckin':
      return { heading: `⏰ ${who} missed a check-in`, body: `No check-in from ${who} by the check-in time on her trip to ${place(j)}.` };
    case 'helpRequest':
      return { heading: `🆘 ${who} asked for help`, body: `${who} needs you now. Trip to ${place(j)}. Please call her.` };
  }
}

export function enabledModes(ct: JourneyContact): PreviewMode[] {
  const modes: PreviewMode[] = [];
  if (ct.arrival) modes.push('arrival');
  if (ct.missedCheckin) modes.push('missedCheckin');
  if (ct.helpRequest) modes.push('helpRequest');
  return modes;
}
