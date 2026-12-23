// 23 Dec 2026: "Transcription failed: We couldn't hear any speech" on the APK.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMicWatch, isNothingHeard, transcribeClips, nothingHeardError, voiceFailureTitle, voiceReasonOf, voiceReasonText } from '../voice/voiceProblem.ts';
import { startRecogniserSession } from '../voice/nativeLiveDictationCore.ts';

/** Stand-in for expo-speech-recognition: same events, driven by the test. */
function fakePhone() {
  const subs = new Set();
  return {
    starts: 0, aborts: 0,
    addListener(name, fn) { const s = { name, fn }; subs.add(s); return { remove: () => subs.delete(s) }; },
    emit(name, ev) { [...subs].filter((s) => s.name === name && subs.has(s)).forEach((s) => s.fn(ev)); },
    start() { this.starts += 1; },
    stop() {},
    abort() { this.aborts += 1; },
    endRound(uri) { this.emit('audioend', { uri }); this.emit('end'); },
    listeners: () => subs.size,
  };
}
const begin = (M, extra = {}, ms = 20) => startRecogniserSession(M, {}, { onText: () => {}, ...extra }, ms);

test('the recogniser restarting does not lose the earlier clip', async () => {
  const M = fakePhone();
  const s = begin(M);
  M.endRound('file://spoken.wav');         // she spoke; the recogniser gave no words
  assert.equal(M.starts, 2);
  const done = s.stop();
  M.endRound('file://silence.wav');
  assert.equal(await done, '');
  assert.deepEqual(s.clips(), ['file://spoken.wav', 'file://silence.wav']);
});

test('when the recogniser quits, the caller is told once so it can record', () => {
  const M = fakePhone();
  let gaveUp = 0;
  begin(M, { onGaveUp: () => { gaveUp += 1; } });
  M.emit('error', { error: 'network' });
  M.endRound('file://tiny.wav');
  assert.equal(gaveUp, 1);
  assert.equal(M.starts, 1);
});

test('three instant empty endings also hand over to the recorder', () => {
  const M = fakePhone();
  let gaveUp = 0;
  begin(M, { onGaveUp: () => { gaveUp += 1; } });
  for (let i = 0; i < 3; i += 1) M.endRound(null);
  assert.equal(gaveUp, 1);
});

test('Done and Cancel are not a hand-over, and Cancel leaves nothing listening', async () => {
  const M = fakePhone();
  let gaveUp = 0;
  const s = begin(M, { onGaveUp: () => { gaveUp += 1; } });
  const done = s.stop(); M.endRound('file://a.wav'); await done;
  const c = begin(M, { onGaveUp: () => { gaveUp += 1; } });
  c.abort();
  assert.equal(M.aborts, 1);
  assert.equal(M.listeners(), 0);
  M.emit('end');
  assert.equal(M.starts, 2);
  assert.equal(gaveUp, 0);
});

test('a recogniser that never answers Done is aborted, which saves its clip', async () => {
  const M = fakePhone();
  M.abort = () => { M.aborts += 1; M.endRound('file://late.wav'); };
  const s = begin(M);
  assert.equal(await s.stop(), '');
  assert.equal(M.aborts, 1);
  assert.deepEqual(s.clips(), ['file://late.wav']);
});

const silent = () => Object.assign(new Error('__transcribe_failed__'), { status: 400 });
test('silent clips are skipped and words from the others are joined', async () => {
  const send = async (u) => { if (u === 'quiet') throw silent(); return { text: u, scriptMismatch: false }; };
  assert.equal((await transcribeClips(['how do I', 'quiet', 'file an FIR'], send)).text, 'how do I file an FIR');
  await assert.rejects(transcribeClips(['quiet', 'quiet'], send), isNothingHeard);
  await assert.rejects(transcribeClips([], send), isNothingHeard);
});

test('a connection or server fault is not "nothing heard"', async () => {
  const send = async () => { throw new Error('__network_error__'); };
  await assert.rejects(transcribeClips(['a', 'b'], send), (e) => !isNothingHeard(e));
  assert.equal(isNothingHeard(Object.assign(new Error('__transcribe_failed__'), { status: 500 })), false);
});

test('Ask: plain wording, and Cancel stops the phone recogniser', () => {
  const s = readFileSync(new URL('../../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(s, /Transcription failed/);
  const cancel = s.slice(s.indexOf('const onLockedCancel'), s.indexOf('const onLockedFinish'));
  assert.match(cancel, /nativeLiveRef\.current\?\.abort\(\)/);
});

const quiet = { recorders: 1, silenced: false, inCall: false, muted: false };
const explained = (...seen) => { const w = createMicWatch(); seen.forEach((x) => w.add({ ...quiet, ...x })); return w; };
test('a silent recording is explained by what the phone reported', () => {
  assert.equal(explained({}).explain('no_sound'), 'no_sound');
  assert.equal(explained({}, { recorders: 2 }, {}).explain('no_sound'), 'other_app');
  assert.equal(explained({ recorders: 2, inCall: true }).explain('no_sound'), 'on_call');
  assert.equal(explained({ silenced: true }).explain('no_sound'), 'mic_blocked');
  assert.equal(createMicWatch().explain('no_sound'), 'no_sound');
});

test('another app is never blamed when there was sound', () => {
  for (const r of ['no_words', 'too_quiet', 'too_short', 'unknown']) assert.equal(explained({ recorders: 2, inCall: true, silenced: true }).explain(r), r);
});

test('the reason survives several clips: the most telling one is kept', async () => {
  const send = async (reason) => { throw Object.assign(new Error('__transcribe_failed__'), { status: 400, reason }); };
  await assert.rejects(transcribeClips(['too_short', 'no_words', 'no_sound'], send), (e) => voiceReasonOf(e) === 'no_words');
  assert.equal(voiceReasonOf({ reason: 'made up' }), 'unknown');
  assert.equal(voiceReasonOf(nothingHeardError('no_sound')), 'no_sound');
});

test('server reasons all have their own words in the app', () => {
  const py = readFileSync(new URL('../../../backend/services/google_stt.py', import.meta.url), 'utf8');
  const reasons = [...py.matchAll(/reason = "(\w+)"/g)].map((m) => m[1]);
  assert.equal(reasons.length, 4);
  for (const r of reasons) { assert.equal(voiceReasonOf({ reason: r }), r); assert.ok(voiceReasonText(r).body); }
});

test('connection, server and limit problems have their own titles', () => {
  assert.equal(voiceFailureTitle(new Error('__network_error__')), "Couldn't reach DHARA");
  assert.equal(voiceFailureTitle({ status: 500 }), 'A problem on our side');
  assert.equal(voiceFailureTitle({ status: 429, serverMessage: 'x' }), 'Daily limit reached');
});
