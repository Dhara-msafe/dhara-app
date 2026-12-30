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
