/**
 * Audio mode for playing sound back (17 Dec 2026).
 *
 * Evidence Locker recordings stayed silent with the phone on silent/vibrate:
 * after recording, the locker reset the audio mode with only
 * `{ allowsRecording: false }`. That drops `playsInSilentMode`, which then
 * falls back to false on iPhone, and expo-audio on Android also refuses to
 * play while the ringer is silent/vibrate when it is false. Every reset now
 * uses this full mode, so saved recordings play out loud like a voice note.
 * (A phone with media volume at 0, or Do Not Disturb muting media, still
 * stays silent: an app can't override that.)
 */
export const PLAYBACK_AUDIO_MODE = {
  allowsRecording: false,
  playsInSilentMode: true,
  shouldPlayInBackground: false,
} as const;
