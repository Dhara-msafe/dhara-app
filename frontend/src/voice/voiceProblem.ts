/**
 * Why a voice question had no words in it, and what to tell the user.
 *
 * Every message states only what was measured: the loudness and length of the
 * recording (the server's x-dhara-voice-reason, or the phone's own meter) and
 * what Android said about the microphone while recording. Android does not say
 * WHICH app holds the microphone, so no app is ever named.
 *
 * Import-free so tests can load it.
 */
export type VoiceReason =
  | 'on_call'        // no sound, and the phone was in a call
  | 'other_app'      // Android silenced us while another app got the sound
  | 'mic_blocked'    // Android silenced us and nobody else was recording
  | 'no_sound'       // no sound at all, cause not known
  | 'too_short'
  | 'too_quiet'      // sound, but far too faint
  | 'no_words'       // clear sound, but no words recognised
  | 'unknown';       // nothing was recorded, or an older server gave no reason

const TEXT: Record<VoiceReason, { title: string; body: string }> = {
  on_call: {
    title: "You're on a call",
    body: "Your phone doesn't let DHARA hear you during a call. End the call and try again, or type your question.",
  },
  other_app: {
    title: 'Another app is using the microphone',
    body: 'DHARA got no sound because another app was recording at the same time. Close that app and try again, or type your question.',
  },
  mic_blocked: {
    title: 'Your phone is blocking the microphone',
    body: "Your phone is not letting DHARA hear anything right now. Check that Microphone access is on in quick settings and try again, or type your question.",
  },
  no_sound: {
    title: 'No sound from your microphone',
    body: "DHARA got no sound from your phone, and your phone didn't say why. Check that microphone access is on and nothing is covering the microphone, then try again, or type your question.",
  },
  too_short: {
    title: 'That was too short',
    body: 'Please speak for at least a second, then tap Done.',
  },
  too_quiet: {
    title: 'Your voice was too soft',
    body: 'We heard only a very faint sound. Hold the phone closer and speak a little louder, or type your question.',
  },
  no_words: {
    title: "We couldn't make out the words",
    body: 'We heard sound, but no clear words. Please try again somewhere quieter, or type your question.',
  },
  unknown: {
    title: "We didn't catch that",
    body: "We couldn't hear you clearly. Please try again, speaking close to the phone, or type your question.",
  },
};

export function voiceReasonText(reason: VoiceReason): { title: string; body: string } {
  return TEXT[reason];
}

export function isVoiceReason(x: unknown): x is VoiceReason {
  return typeof x === 'string' && Object.prototype.hasOwnProperty.call(TEXT, x);
}

/** What Android says about DHARA's own recording (patched
 * expo-speech-recognition, Android 10+). null when it can't be known. */
export type MicStatus = {
  /** Android is giving DHARA's recording silence instead of sound. */
  silenced: boolean;
  /** Someone other than that recording is really getting sound. */
  othersRecording: boolean;
  inCall: boolean;
};

/** Remembers why Android silenced DHARA's own recording, if it ever did.
 * Another app merely recording at the same time proves nothing. */
export function createMicWatch() {
  let call = false;
  let other = false;
  let blocked = false;
  return {
    add(s: MicStatus | null | undefined) {
      if (!s?.silenced) return;
      if (s.inCall) call = true;
      else if (s.othersRecording) other = true;
      else blocked = true;
    },
    /** Only a recording that really was silent is explained this way. */
    explain(reason: VoiceReason): VoiceReason {
      if (reason !== 'no_sound') return reason;
      if (call) return 'on_call';
      if (other) return 'other_app';
      if (blocked) return 'mic_blocked';
      return reason;
    },
  };
}

// With several clips, the one that got furthest tells the most.
const RANK: VoiceReason[] = ['unknown', 'too_short', 'no_sound', 'too_quiet', 'no_words'];
export function moreTelling(a: VoiceReason, b: VoiceReason): VoiceReason {
  return RANK.indexOf(b) > RANK.indexOf(a) ? b : a;
}

/** Error for "there were no words", carrying the reason. */
export function nothingHeardError(reason: VoiceReason = 'unknown'): Error {
  return Object.assign(new Error('__no_recording__'), { reason });
}

export function voiceReasonOf(err: unknown): VoiceReason {
  const r = (err as any)?.reason;
  return isVoiceReason(r) ? r : 'unknown';
}

/** Title for a failure that is not about what was recorded. */
export function voiceFailureTitle(err: unknown): string {
  const e = err as any;
  if (String(e?.message || '').includes('__network_error__')) return "Couldn't reach DHARA";
  if (e?.status === 413) return 'Recording too long';
  if (e?.status === 429) return e?.serverMessage ? 'Daily limit reached' : 'Please wait a moment';
  if (e?.status >= 500) return 'A problem on our side';
  return "Your question didn't go through";
}

/**
 * Send several clips of one question and join the words. A clip with nothing
 * in it (HTTP 400: silent, empty or too short) is skipped; when every clip is
 * like that, the most telling reason is thrown so the caller can explain it.
 */
export async function transcribeClips<T extends { text: string }>(
  uris: string[],
  send: (uri: string) => Promise<T>,
): Promise<T> {
  let last: T | null = null;
  let all = '';
  let reason: VoiceReason = 'unknown';
  for (const uri of uris) {
    try {
      const r = await send(uri);
      const text = (r.text || '').trim();
      if (text) { last = r; all = `${all} ${text}`.trim(); }
    } catch (e) {
      if (!isNothingHeard(e)) throw e;
      reason = moreTelling(reason, voiceReasonOf(e));
    }
  }
  if (!last) throw nothingHeardError(reason);
  return Object.assign({}, last, { text: all });
}

/** True when the recording had no usable words in it (not a fault of the
 * connection or the server), so sending it again cannot help. */
export function isNothingHeard(err: unknown): boolean {
  const e = err as any;
  return String(e?.message || '') === '__no_recording__' || e?.status === 400;
}
