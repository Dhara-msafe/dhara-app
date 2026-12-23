// 23 Dec 2026: "Transcription failed: We couldn't hear any speech" on the APK.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMicWatch, isNothingHeard, transcribeClips, nothingHeardError, voiceFailureTitle, voiceReasonOf, voiceReasonText } from '../voice/voiceProblem.ts';
import { joinWavs, preferredRecogniser, startRecogniserSession } from '../voice/nativeLiveDictationCore.ts';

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

const seen = (...xs) => { const w = createMicWatch(); xs.forEach((x) => w.add(x)); return w; };
const st = (silenced, othersRecording = false, inCall = false) => ({ silenced, othersRecording, inCall });
test('a silent recording is explained only when Android silenced DHARA itself', () => {
  assert.equal(seen(st(true, true)).explain('no_sound'), 'other_app');
  assert.equal(seen(st(true, true, true)).explain('no_sound'), 'on_call');
  assert.equal(seen(st(true)).explain('no_sound'), 'mic_blocked');
  // Others recording, or a call, while DHARA was NOT silenced proves nothing.
  assert.equal(seen(st(false, true, true)).explain('no_sound'), 'no_sound');
  assert.equal(seen(null).explain('no_sound'), 'no_sound');
});

test('another app is never blamed when there was sound', () => {
  for (const r of ['no_words', 'too_quiet', 'too_short', 'unknown']) assert.equal(seen(st(true, true, true)).explain(r), r);
});

test('a recogniser that goes dead part-way is noticed at Done', async () => {
  const run = async (silentFor) => {
    const M = fakePhone(); const s = begin(M, { onLevelDb: () => {} });
    const now = Date.now; const t0 = now();
    M.emit('volumechange', { value: 3 });
    M.emit('result', { results: [{ transcript: 'how do I' }], isFinal: false });
    Date.now = () => t0 + silentFor;
    const done = s.stop(); Date.now = now; M.endRound('file://all.wav');
    assert.equal(await done, 'how do I');
    return s.stalled();
  };
  assert.equal(await run(200), false);
  assert.equal(await run(4000), true);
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

function wav(samples, rate = 16000) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => b.writeInt16LE(v, 44 + i * 2));
  return new Uint8Array(b);
}
test('the pieces of one question are joined into one valid recording', () => {
  assert.deepEqual(joinWavs([wav([1, 2]), wav([]), wav([3])], 1e6), wav([1, 2, 3]));
  assert.equal(joinWavs([wav([1]), wav([2], 8000)], 1e6), null);          // different sound format
  assert.equal(joinWavs([wav([1]), new Uint8Array(60)], 1e6), null);      // not a WAV
  assert.equal(joinWavs([wav([1, 2]), wav([3])], 48), null);              // too big for one upload
});

test("Google's recogniser is asked for only when the phone defaults to another one", () => {
  const g = 'com.google.android.tts'; const s = 'com.samsung.android.bixby.agent';
  assert.equal(preferredRecogniser(s, [s, g]), g);
  assert.equal(preferredRecogniser(s, [s]), undefined);
  assert.equal(preferredRecogniser('com.google.android.as', [g]), undefined);
});

test('the log line about the recogniser has the shape the server accepts', () => {
  const py = readFileSync(new URL('../../../backend/api/chat_router.py', import.meta.url), 'utf8');
  const shape = new RegExp(`^${py.match(/re\.fullmatch\(r"(rounds=[^"]+)"/)[1]}$`);
  const M = fakePhone();
  const s = begin(M);
  assert.match(s.story(), shape);
  M.emit('error', { error: 'no-speech' }); M.endRound('file://a.wav');
  M.emit('error', { error: 'network' }); M.endRound('file://b.wav');
  assert.equal(s.story(), 'rounds=2;clips=2;quit=1;errors=no-speech,network');
  assert.match(s.story(), shape);
});

test('the Android recorder saves to the file first, so a stalled recogniser cannot cut the recording', () => {
  const p = readFileSync(new URL('../../patches/expo-speech-recognition+58.2.0.patch', import.meta.url), 'utf8');
  assert.match(p, /^-\s+outputStream\?\.write\(data, 0, read\)/m);
  assert.match(p, /^\+\s+thread \{ feedRecogniser\(\) \}/m);
});
