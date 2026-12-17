// 17 Dec 2026 batch: code phrase flow on Ask, locker playback on silent,
// Me tab request loop. Source checks (the flows need a real phone).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const ask = read('app/(tabs)/index.tsx');
const locker = read('app/women/evidence-locker.tsx');
const provider = read('src/women/EvidenceRecorderProvider.tsx');
const auth = read('src/auth.tsx');

test('refreshUser keeps one identity, so effects that depend on it do not loop', () => {
  assert.match(auth, /const refreshUser = useCallback\(\(\) => refreshUserImpl\.current\(\), \[\]\);/);
});

test('typed and spoken text both go through the same code phrase intercept', () => {
  assert.match(ask, /if \(await interceptCodePhrase\(q\)\) return;/);
  const spoken = ask.match(/if \(await interceptCodePhraseRef\.current\(\w+\)\) \{ setTranscribing\(false\); return; \}/g) || [];
  assert.ok(spoken.length >= 5, `every "we heard" path checks the phrase first (found ${spoken.length})`);
});

test('a code phrase shuts Ask listening before the locker records, and stays on Ask', () => {
  const body = ask.slice(ask.indexOf('const interceptCodePhrase = useCallback'), ask.indexOf('const interceptCodePhraseRef'));
  assert.ok(body.indexOf('quietAllListening()') < body.indexOf('triggerSafetySequence('));
  assert.doesNotMatch(body, /router\.push/);
  assert.doesNotMatch(body, /navigateToSilentAlert/);
});

test('tapping the Ask mic during a code phrase recording stops and saves it first', () => {
  assert.match(ask, /getEvidenceOwner\(\) === 'trigger'\s*\n?\s*\? stopTriggerRecording\(\)/);
  assert.match(ask, /freeMic\.then\(\(\) => startRecording\(\)\)/);
});

test('stopping a code phrase recording saves it into the locker and frees the mic', () => {
  const stop = provider.slice(provider.indexOf('const stopTriggerRecording'), provider.indexOf('// ── EvidenceLocker path'));
  assert.match(stop, /await saveRecording\(scope, uri\)/);
  assert.ok(stop.indexOf('saveRecording') < stop.indexOf('releaseArbiter()'));
  assert.match(stop, /return \{ saved, item, scope \};/);
});

test('the locker Stop button handles a code phrase recording through the provider', () => {
  const save = locker.slice(locker.indexOf('const save = async () => {'));
  const trig = save.indexOf("if (getOwner() === 'trigger') {");
  const raw = save.indexOf('if (state.isRecording) {');
  assert.ok(trig > 0 && trig < raw, 'trigger check runs before the raw recorder stop');
});

test('locker playback and every audio reset keep playsInSilentMode on', () => {
  assert.doesNotMatch(locker, /setAudioModeAsync\(\{ allowsRecording: false \}\)/);
  assert.doesNotMatch(provider, /setAudioModeAsync\(\{ allowsRecording: false \}\)/);
  const mode = read('src/media/playbackAudioMode.ts');
  assert.match(mode, /playsInSilentMode: true/);
  const play = locker.slice(locker.indexOf('const play = useCallback'), locker.indexOf('const previewVideo'));
  assert.match(play, /setAudioModeAsync\(PLAYBACK_AUDIO_MODE\)/);
});

test('the recorder provider itself still makes no network call', () => {
  assert.doesNotMatch(provider, /fetch\(|traceEvent/);
});
