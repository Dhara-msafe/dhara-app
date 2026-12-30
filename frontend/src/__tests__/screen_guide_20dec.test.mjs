// Screen guide boxes (owner, 20 Dec 2026): every language has every box and
// button, draft languages fall back to English, and each screen is wired.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GUIDE_STRINGS, GUIDE_DRAFT_LANGS, guideLang } from '../guide/guideStrings.ts';

const KEYS = ['h1','h2','h3','h4','h5','h6','a1','a2','a3','a4','o1','o2','o3','o4','o5','o6','o7','o8','o9','o10','o11','s1','s2','s3','s4','s5','s6'];

test('all 23 app languages have every box and button', () => {
  assert.equal(Object.keys(GUIDE_STRINGS).length, 23);
  for (const [code, L] of Object.entries(GUIDE_STRINGS)) {
    for (const k of ['skip', 'back', 'next', 'done', 'of']) assert.ok(L.ui[k], `${code} ui.${k}`);
    assert.match(L.ui.of, /\{n\}/); assert.match(L.ui.of, /\{t\}/);
    for (const k of KEYS) assert.ok(L.boxes[k]?.title && L.boxes[k]?.body, `${code} ${k}`);
  }
});

test('draft languages and unknown codes show English; Telugu shows Telugu', () => {
  for (const code of GUIDE_DRAFT_LANGS) assert.equal(guideLang(code), GUIDE_STRINGS.en);
  assert.equal(guideLang('xx'), GUIDE_STRINGS.en);
  assert.equal(guideLang(undefined), GUIDE_STRINGS.en);
  assert.equal(guideLang('te'), GUIDE_STRINGS.te);
  assert.equal(GUIDE_STRINGS.ur.rtl, true);
});

test('each screen mounts its guide', () => {
  const wired = {
    'app/(tabs)/home.tsx': 'screen="home"',
    'app/(tabs)/index.tsx': 'screen="ask"',
    'app/women/head-out/destination.tsx': 'guideScreen="headout.destination"',
    'app/women/head-out/radius.tsx': 'screen="headout.radius"',
    'app/women/head-out/circle.tsx': 'screen="headout.circle"',
    'app/women/head-out/index.tsx': 'screen="headout.trip"',
    'app/women-shield.tsx': 'screen="shield"',
  };
  for (const [f, needle] of Object.entries(wired)) assert.ok(readFileSync(f, 'utf8').includes(needle), f);
  // Batch C (20 Dec): the recap guide box was folded into the Head Out intro card.
  assert.doesNotMatch(readFileSync('app/women/head-out/circle.tsx', 'utf8'), /screen="headout.recap"/);
  assert.match(readFileSync('src/women/ShieldPinGate.tsx', 'utf8'), /useGuideBlocker\('shield-pin'/);
  assert.match(readFileSync('src/components/LanguageOnboardModal.tsx', 'utf8'), /useGuideBlocker\('lang-onboard'/);
});

test('Home Women\u2019s Shield title is one navy button into the Shield', () => {
  const home = readFileSync('app/(tabs)/home.tsx', 'utf8');
  assert.match(home, /testID="home-shield-button"/);
  assert.doesNotMatch(home, /<Panel tone="blue" title="Women’s Shield"/);
});

test('Me has "Take the app tour"; first Ask visit runs the guide, and closing it never starts the mic', () => {
  const me = readFileSync('app/(tabs)/me.tsx', 'utf8');
  assert.match(me, /key: 'me\.tour'/);
  // Batch A: the row opens a small menu (src/guide/TourMenu.tsx).
  assert.match(me, /<TourMenu visible=\{tourOpen\}/);
  const ask = readFileSync('app/(tabs)/index.tsx', 'utf8');
  assert.match(ask, /guideShouldShow\('ask'\)\.then/);
  // 30 Dec 2026 (QA report): only a tap starts the mic.
  assert.match(ask, /if \(!show\) startEntryMicRef\.current\(\);/);
  assert.doesNotMatch(ask, /onAskGuideClose|pendingGuideMic/);
});
