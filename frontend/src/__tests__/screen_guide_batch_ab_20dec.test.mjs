// Screen guide Batch A + B (owner, 20 Dec 2026 evening): shorter guides,
// Try it, first-time tips, tour menu, calm Shield first visit, pointer +
// dots, speaker button, screen-reader focus, and "why" cards before the
// phone's mic / location / notification pop-ups.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(f, 'utf8');
const extraSrc = read('src/guide/guideExtra.ts');
const EXTRA = Object.fromEntries(
  [...extraSrc.matchAll(/^ {2}"([a-z]+)": (\{.*\}),$/gm)].map(([, code, json]) => [code, JSON.parse(json)]),
);

test('new guide words exist in English and every non-draft language', () => {
  const langs = ['en', 'hi', 'bn', 'ta', 'te', 'mr', 'gu', 'kn', 'ml', 'pa', 'or', 'as', 'ur', 'sd', 'ne', 'sa', 'kok', 'mai', 'doi', 'ks', 'brx', 'mni', 'sat'];
  assert.deepEqual(Object.keys(EXTRA).sort(), [...langs].sort());
  const keys = Object.keys(EXTRA.en);
  assert.equal(keys.length, 66); // 37 Batch A/B + 25 Batch C + 4 skip choice
  for (const code of langs) for (const k of keys) assert.ok(EXTRA[code][k]?.trim(), `${code}.${k}`);
  // Kept in English everywhere, like the guide boxes.
  for (const code of langs) assert.match(EXTRA[code].topics, /DHARA/, code);
  assert.match(extraSrc, /GUIDE_DRAFT_LANGS\.includes\(c\)\) return GUIDE_EXTRA\.en/);
});

test('Home guide is 3 boxes with Try it; Ask guide is 3 boxes', () => {
  const home = read('app/(tabs)/home.tsx');
  const homeSteps = home.slice(home.indexOf('const HOME_GUIDE'), home.indexOf('];', home.indexOf('const HOME_GUIDE')));
  assert.equal((homeSteps.match(/target:/g) || []).length, 3);
  assert.match(homeSteps, /home\.sos[\s\S]*home\.mic', key: 'h2', body: 'mic'[\s\S]*home\.shieldBtn/);
  assert.match(home, /onTryIt=\{\(\) => router\.push\(\{ pathname: '\/\(tabs\)', params: \{ autostartMic: [^}]*fromTour: '1' \} \}\)\}/);
  const ask = read('app/(tabs)/index.tsx');
  const askSteps = ask.slice(ask.indexOf('const ASK_GUIDE'), ask.indexOf('];', ask.indexOf('const ASK_GUIDE')));
  assert.equal((askSteps.match(/target:/g) || []).length, 3);
  assert.doesNotMatch(askSteps, /ask\.notice/);
  assert.match(ask, /if \(entryParams\.fromTour\)/);
  assert.match(ask, /!askGuideDeferred\}/);
});

test('guide box: dots, pointer, DHARA mark, speaker, screen-reader focus, scrolls instead of covering', () => {
  const g = read('src/guide/ScreenGuide.tsx');
  for (const id of ['guide-dots', 'guide-speak', 'guide-try', 'guide-next', 'guide-skip']) assert.match(g, new RegExp(`testID="${id}"`));
  assert.match(g, /pointerUp|pointerDown/);
  assert.match(g, /AccessibilityInfo\.setAccessibilityFocus/);
  assert.match(g, /isReduceMotionEnabled/);
  assert.match(g, /maxHeight/);
  assert.match(g, /getGuideSpeak\(\)/);
  assert.match(g, /useScreenSpeech\(\)/);
});

test('first-time tips on Rights, My files and Me; tour menu; Settings switch', () => {
  assert.match(read('app/(tabs)/rights.tsx'), /<FirstTip name="rights" text="tipRights"/);
  assert.match(read('app/(tabs)/myfiles.tsx'), /<FirstTip name="myfiles" text="tipFiles"/);
  assert.match(read('app/(tabs)/me.tsx'), /<FirstTip name="me" text="tipMe"/);
  const menu = read('src/guide/TourMenu.tsx');
  for (const id of ['home', 'ask', 'headout', 'shield', 'all']) assert.match(menu, new RegExp(`id: '${id}'`));
  assert.match(menu, /isShieldHiddenOnHome\(\)/);
  assert.match(read('app/(tabs)/settings.tsx'), /testID="guide-speak-switch"/);
});

test('Women\u2019s Shield first visit: no automatic lesson page; lesson clears its New mark', () => {
  const ws = read('app/women-shield.tsx');
  assert.doesNotMatch(ws, /router\.push\('\/women\/panic-lesson'\);/);
  assert.match(ws, /testID="ws-lesson-new"/);
  assert.match(read('app/women/panic-lesson.tsx'), /setItem\('ws_panic_lesson_seen', '1'\)/);
});

test('why cards come before the phone\u2019s own mic, location and notification pop-ups', () => {
  const why = read('src/permissions/PermissionWhy.tsx');
  assert.match(why, /useGuideBlocker\('perm-why'/);
  assert.match(why, /Linking\.openSettings/);
  assert.match(read('app/_layout.tsx'), /<PermissionWhyHost \/>/);
  assert.match(read('app/(tabs)/index.tsx'), /if \(!\(await askWithWhy\('microphone'\)\)\) return;/);
  assert.match(read('src/women/useLivePosition.ts'), /why\('location'\)/);
  assert.match(read('src/women/DestinationPicker.tsx'), /live\.request\(\{ skipWhy: true \}\)/);
  assert.match(read('app/invite/[id].tsx'), /askWithWhy\('notifications'\)/);
});
