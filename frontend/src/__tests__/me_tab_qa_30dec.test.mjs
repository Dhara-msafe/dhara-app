// 30 Dec 2026, QA report on the Me tab: ME-03 (continue an old chat) and
// ME-05 (say that the download worked).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (...p) => readFileSync(join(root, ...p), 'utf8');

test('an old chat offers "Continue this chat" and hands its messages to Ask', () => {
  assert.match(read('app', 'session', '[id].tsx'), /testID="continue-chat"[\s\S]*continueInAsk\(id, messages\);[\s\S]*router\.dismissTo\('\/\(tabs\)'\)/);
});

test('Ask shows that chat and keeps its session id', () => {
  assert.match(read('app', '(tabs)', 'index.tsx'), /takeContinuedChat\(\)[\s\S]*setSessionId\(chat\.id\);\s*setMessages\(chat\.messages\)/);
});

test('My data confirms the download on web and phone', () => {
  const s = read('app', 'my-data.tsx');
  assert.equal(s.match(/setExportDone\(true\)/g).length, 2);
  assert.match(s, /my-data-export-done/);
});

test('the new button has words in every app language', () => {
  const dir = join(root, 'src', 'lang', 'words');
  const files = readdirSync(dir).filter((f) => f !== 'districts.json');
  assert.ok(files.length >= 22);
  for (const f of files) assert.ok(JSON.parse(readFileSync(join(dir, f), 'utf8'))['Continue this chat'], f);
});

test('closing the Ask guide never starts the mic; only a tap does', () => {
  const s = read('app', '(tabs)', 'index.tsx');
  assert.match(s, /if \(!show\) startEntryMicRef\.current\(\);/);
  assert.doesNotMatch(s, /onAskGuideClose|pendingGuideMic/);
});

test('Edit profile checks the birth date with the same rules as sign-up', () => {
  const s = read('app', 'edit-profile.tsx');
  assert.match(s, /dobProblem\(`\$\{d\}\/\$\{m\}\/\$\{y\}`\)/);
  assert.match(s, /return dob \? dobIsoProblem\(dob\) : null;/);
  assert.match(s, /dobIsoProblem\(dob\) === null\s*\? <Text[^>]*>✓ Age confirmed 18\+/);
  assert.doesNotMatch(s, /new Date\(dob\)/);
});

test('the saved mark in Ask follows the Saved answers list', async () => {
  const { withSavedMarks } = await import('../chat/savedMarks.ts');
  const chat = [
    { id: 'u1', role: 'user', content: 'Q1' }, { id: 'a1', role: 'assistant', content: 'Same answer', saved: true },
    { id: 'u2', role: 'user', content: 'Q2' }, { id: 'a2', role: 'assistant', content: 'Same answer' },
  ];
  // deleted from the list: the mark goes, so it can be saved again
  assert.deepEqual(withSavedMarks(chat, []).map((m) => !!m.saved), [false, false, false, false]);
  // saved earlier, chat opened again: only that answer is marked
  assert.deepEqual(withSavedMarks(chat, [{ question: 'Q2', answer: 'Same answer' }]).map((m) => !!m.saved), [false, false, false, true]);
  // nothing changed: the same list, so the screen is not drawn again
  assert.equal(withSavedMarks(chat, [{ question: 'Q1', answer: 'Same answer' }]), chat);
  assert.match(read('app', '(tabs)', 'index.tsx'), /\[focused, chatIsActive, streaming, sessionId\]/);
});

test('sign-up confirms a correct birth date like Edit profile', () => {
  assert.match(read('app', 'signup.tsx'), /length === 8 && !liveDobMsg && \(\s*<Text testID="signup-dob-ok"[^>]*>✓ Age confirmed 18\+/);
});

test('Settings shows the Terms version, never the privacy notice date', () => {
  const s = read('app', '(tabs)', 'settings.tsx');
  assert.match(s, /user\?\.legal_terms_version \? `Accepted v\$\{user\.legal_terms_version\}` : 'Accepted'/);
  assert.doesNotMatch(s, /user\?\.terms_version/);
  const dir = join(root, 'src', 'lang', 'words');
  for (const f of readdirSync(dir).filter((x) => x !== 'districts.json')) assert.ok(JSON.parse(readFileSync(join(dir, f), 'utf8'))['Accepted · {0}'], f);
});

// ── The small points of the same report ──────────────────────────────────
test('the SOS list has cyber fraud 1930 and human rights 14433', () => {
  const s = read('src', 'components', 'SOSButton.tsx');
  for (const n of ['112', '100', '181', '1098', '15100', '108', '1930', '14433']) assert.match(s, new RegExp(`number: '${n}'`));
});

test('a 4th interest says why it is not added, in every language', () => {
  const s = read('app', '(tabs)', 'me.tsx');
  assert.match(s, /setLimitHint\(true\);\s*return;/);
  assert.match(s, /testID="interest-limit"[^>]*accessibilityRole="alert"/);
  const dir = join(root, 'src', 'lang', 'words');
  for (const f of readdirSync(dir).filter((x) => x !== 'districts.json')) assert.ok(JSON.parse(readFileSync(join(dir, f), 'utf8'))['You can pick up to 3. Tap one to remove it first.'], f);
});

test('the volume slider has a name and moves with the keyboard', async () => {
  assert.match(read('app', '(tabs)', 'settings.tsx'), /testID="tts-volume-slider"\s*accessibilityLabel="Speaker volume"/);
  const { volumeForKey } = await import('../volumeKeys.ts');
  assert.equal(volumeForKey('ArrowLeft', 1), 0.95);
  assert.equal(volumeForKey('ArrowRight', 1), 1);
  assert.equal(volumeForKey('ArrowDown', 0), 0);
  assert.equal(volumeForKey('Home', 0.5), 0);
  assert.equal(volumeForKey('Tab', 0.5), null);
});

test('no switch sets the switch role a second time', () => {
  for (const f of [['app', '(tabs)', 'settings.tsx'], ['src', 'restore', 'AccountCopyRow.tsx']]) {
    for (const [sw] of read(...f).matchAll(/<Switch\b.*?\/>/gs)) assert.doesNotMatch(sw, /accessibilityRole/);
  }
});

test('Privacy Choices has a Back button', () => {
  assert.match(read('app', 'consent.tsx'), /testID="consent-back"[\s\S]{0,120}goBackOr\(router, '\/\(tabs\)\/settings'\)/);
});

test('the first tap on the mic or Send counts while the text box is in use', () => {
  const s = read('app', '(tabs)', 'index.tsx');
  assert.match(s, /onMouseDown: \(e: any\) => e\.preventDefault\(\)/);
  for (const id of ['send-button', 'mic-button']) assert.match(s, new RegExp(`testID="${id}"\\s*\\{\\.\\.\\.keepTypingBarStill\\}`));
});

test('Edit profile fills its boxes when the account loads after a refresh', () => {
  assert.match(read('app', 'edit-profile.tsx'), /filledFor\.current === user\.id\) return;[\s\S]*setDob\(/);
});
