// 18 Dec 2026 voice safety: source checks for the wiring (the flows need a
// real phone; these keep the safety rules from being lost in a refactor).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const ask = read('app/(tabs)/index.tsx');
const layout = read('app/_layout.tsx');
const hf = read('src/safety/HandsFreeSafety.tsx');
const listener = read('src/safety/handsFreeListener.ts');
const trigger = read('src/safety/phraseTrigger.ts');
const phraseScreen = read('app/women/code-phrase.tsx');
const me = read('app/(tabs)/me.tsx');
const fj = read('app/family-journey/index.tsx');
const envExample = read('.env.example');

test('flag defaults off and is documented', () => {
  assert.match(read('src/safety/handsFreeState.ts'), /EXPO_PUBLIC_VOICE_SAFETY_V1 === 'true'/);
  assert.match(envExample, /EXPO_PUBLIC_VOICE_SAFETY_V1=false/);
  assert.match(hf, /if \(!S\.VOICE_SAFETY_ENABLED\) return null;/);
});

test('the engine is mounted once, app-wide, inside the evidence recorder', () => {
  assert.equal((layout.match(/<HandsFreeSafety \/>/g) || []).length, 1);
  assert.ok(layout.indexOf('<HandsFreeSafety />') < layout.indexOf('</EvidenceRecorderProvider>'));
});

test('flag off: Ask keeps the old exact match and quiet recording', () => {
  assert.match(ask, /if \(!VOICE_SAFETY_ENABLED && stored && isCodePhraseMatch\(q, stored\)\)/);
});

test('flag on: typed and spoken phrases use the one shared safety step', () => {
  assert.match(ask, /if \(VOICE_SAFETY_ENABLED && stored && containsCodePhrase\(q, stored\)\)/);
  assert.match(ask, /await runSafetyPhrase\(\{/);
  assert.match(hf, /void runSafetyPhrase\(\{/);
});

test('the shared step records, alerts the circle and never sends the phrase anywhere', () => {
  assert.ok(trigger.indexOf('triggerSafetySequence(') < trigger.indexOf('sendSilentAlert('));
  assert.doesNotMatch(trigger, /console\.(log|warn|info)/);
  assert.doesNotMatch(listener, /console\.(log|warn|info)/);
  assert.doesNotMatch(trigger, /fetch\(/);   // only through the existing api helpers
});

test('the Ask mic takes the mic back from hands-free first, and gives it back', () => {
  const start = ask.slice(ask.indexOf('const startRecording = useCallback'), ask.indexOf('const enterConfirming'));
  assert.match(start, /await pauseHandsFreeAndWait\('ask-mic'\)/);
  assert.match(start, /resumeHandsFree\('ask-mic'\)/);
  assert.match(ask, /if \(VOICE_SAFETY_ENABLED && !recording && !transcribing\) resumeHandsFree\('ask-mic'\);/);
  assert.match(ask, /if \(speakingId\) pauseHandsFree\('tts'\); else resumeHandsFree\('tts'\);/);
});

test('hands-free stops in the background and while the Evidence Locker records', () => {
  assert.match(hf, /AppState\.addEventListener\('change', \(st\) => S\.setInputs\(\{ appActive: st === 'active' \}\)\)/);
  assert.match(hf, /if \(recordingOwner\) S\.pause\('evidence'\); else S\.resume\('evidence'\);/);
});

test('Call 112 only opens the dialler; nothing dials by itself', () => {
  assert.match(hf, /Linking\.openURL\('tel:112'\)/);
  assert.doesNotMatch(hf, /RNImmediatePhoneCall|CALL_PHONE|immediatePhoneCall/);
});

test("I'm safe needs a second tap before it sends", () => {
  assert.match(hf, /if \(!confirmSafe\) \{ setConfirmSafe\(true\); return; \}/);
});

test('location is never asked for during an emergency', () => {
  assert.match(hf, /getForegroundPermissionsAsync/);
  assert.doesNotMatch(hf, /requestForegroundPermissionsAsync/);
});

test('one setting, three ways in', () => {
  assert.match(phraseScreen, /testID="voice-safety-listen-switch"/);
  assert.match(me, /route: '\/women\/code-phrase\?from=me'/);
  assert.match(fj, /router\.push\('\/women\/code-phrase\?from=family'\)/);
});

test('the switch needs a saved 2+ word phrase and asks for permission when turned on', () => {
  assert.match(phraseScreen, /phraseWordCount\(phrase\) >= MIN_WORDS_FOR_IN_SENTENCE/);
  assert.match(phraseScreen, /await requestListenPermission\(\)/);
  assert.match(phraseScreen, /notifyPhraseChanged\(\);/);
});

// 18 Dec 2026: what her circle sees after she taps "I'm safe".
const list = read('app/alerts/index.tsx');
const detail = read('app/alerts/[id].tsx');
const tcApi = read('src/trustedCircle/api.ts');

test('a cancelled silent alert shows grey with "Cancelled · said safe at"', () => {
  assert.match(tcApi, /cancelled_at\?: string \| null;/);
  assert.match(list, /const tone = cancelledAt \? c\.muted : colorFor\(type\);/);
  assert.match(list, /Cancelled · said safe at \$\{cancelledTimeLabel\(cancelledAt\)\}/);
});

test('the cancelled alert is no longer red and explains itself', () => {
  assert.match(detail, /URGENT_SET\.has\(alert\.type\) && !alert\.cancelled_at \? styles\.bannerUrgent : styles\.bannerNeutral/);
  assert.match(detail, /testID="alert-cancelled-note"/);
  assert.match(detail, /said they are safe at \{cancelledTimeLabel\(alert\.cancelled_at\)\}/);
});

test('the "I\'m safe" message has its own green shield and words', () => {
  assert.match(list, /case 'silent_alert_clear': return 'shield-checkmark';/);
  assert.match(list, /'sharing_ended', 'silent_alert_clear'[,\]]/);
  assert.match(detail, /silent_alert_clear: +\(n\) => `\$\{n\} says they are safe\./);
});
