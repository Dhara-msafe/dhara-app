import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openToUnder18 } from '../under18Routes.ts';
import { HELPLINES } from '../helplines.ts';
import { phraseNotice } from '../safety/phraseNoticeText.ts';

const read = (f: string) => readFileSync(f, 'utf8');

test('under 18: AI, drafts, accounts and Head Out are closed; help and rights stay open', () => {
  for (const s of ['(tabs)', 'login', 'signup', 'fir-draft', 'drafts', 'scan', 'women', 'visitor', 'my-data', 'session']) assert.equal(openToUnder18(s), false, s);
  for (const s of ['under-18', 'emergency', 'consent', 'language', 'delete-account', 'children', undefined]) assert.equal(openToUnder18(s), true, String(s));
  const layout = read('app/_layout.tsx');
  assert.match(layout, /if \(!loading && under18 && !openToUnder18\(segments\[0\]\)\) \{ router\.replace\('\/under-18'/);
});

test('the emergency warning is word for word and on every safety screen', () => {
  assert.ok(read('src/components/EmergencyWarning.tsx').includes("'In danger? Call 112 now. DHARA is not an emergency service, and nobody at DHARA is watching your journey. Alerts can be delayed or may fail.'"));
  for (const f of ['app/emergency.tsx', 'app/women/silent-alert.tsx', 'app/women/code-phrase.tsx', ...['index', 'destination', 'radius', 'circle', 'practice'].map((n) => `app/women/head-out/${n}.tsx`)]) {
    assert.match(read(f), /<EmergencyWarning( dark)? \/>/, f);
  }
});

test('the phrase notice covers listening, the speech service, the alert and how to stop, before the phone asks', () => {
  const member = phraseNotice(false).map((p) => p.text).join(' ');
  for (const words of ['Only while DHARA is open', 'over the internet', 'recording starts', 'trusted circle at once', 'location', 'Turn off the same switch']) assert.ok(member.includes(words), words);
  assert.ok(phraseNotice(true).some((p) => p.text.includes('nobody is alerted')));
  const page = read('app/women/code-phrase.tsx');
  assert.match(page, /if \(v\) \{ setShowNotice\(true\); return; \}/);
  assert.equal(page.match(/requestListenPermission\(\)/g)?.length, 1, 'the phone is asked only after the person agrees');
});

test('small text on the consent and under-18 pages reaches 4.5:1', () => {
  const hex = (name: string) => read('src/theme.ts').match(new RegExp(`\\b${name}: '(#[0-9A-Fa-f]{6})'`))![1];
  const lum = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const bg of ['cream', 'surface', 'background', 'divider']) assert.ok(ratio(hex('disabledFg'), hex(bg)) >= 4.5, `${bg} ${ratio(hex('disabledFg'), hex(bg))}`);
  for (const f of ['src/consentStyles.ts', 'app/under-18.tsx', 'src/components/ConsentPublicHelp.tsx', 'src/components/ConsentTermsModal.tsx']) assert.match(read(f), /theme\.colors\.disabledFg/, f);
});

test('under 18: every helpline is listed, every way in locks the app, and a just-made account is closed', () => {
  assert.deepEqual(HELPLINES.map((h) => h.num), ['1098', '181', '1930', '14416']);
  assert.match(read('src/components/ConsentPublicHelp.tsx'), /num: '112'.*\.\.\.HELPLINES/);
  assert.match(read('app/emergency.tsx'), /const calls = HELPLINES;/);
  const page = read('app/under-18.tsx');
  assert.match(page, /<ConsentPublicHelp .*backLabel="Back"/, 'not "Back to consent": it opens from the under-18 page');
  assert.match(page, /api\/account\/under-18/);
  for (const f of ['signup', 'login', 'complete-profile']) assert.match(read(`app/${f}.tsx`), /void setUnder18\(true\);/, f);
  assert.equal(openToUnder18('complete-profile'), false, 'the layout moves on to the under-18 page');
});
