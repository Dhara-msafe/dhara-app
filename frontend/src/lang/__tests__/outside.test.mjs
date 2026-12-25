// Notifications the phone draws itself, in the chosen language.
// node --test src/lang/__tests__/outside.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const nodeRequire = createRequire(path.join(root, 'package.json'));
const babel = nodeRequire('@babel/core');
const phone = new Map();
const asyncStorage = {
  __esModule: true,
  default: { getItem: async (k) => phone.get(k) ?? null, setItem: async (k, v) => { phone.set(k, v); } },
};

/** A fresh copy of the module, as when Android starts the app's background task. */
function load(rel, cache = {}) {
  const file = path.join(root, rel);
  if (cache[file]) return cache[file].exports;
  const source = fs.readFileSync(file, 'utf8').replace(/await import\(/g, 'await require(');
  const { code } = babel.transformSync(source, {
    filename: file, babelrc: false, configFile: false,
    presets: [nodeRequire.resolve('@babel/preset-typescript')],
    plugins: [nodeRequire.resolve('@babel/plugin-transform-modules-commonjs')],
  });
  const module = (cache[file] = { exports: {} });
  const req = (id) => {
    if (id === '@react-native-async-storage/async-storage') return asyncStorage;
    if (id.startsWith('./') && !id.endsWith('.json')) return load(path.relative(root, path.join(path.dirname(file), `${id}.ts`)), cache);
    return createRequire(file)(id);
  };
  new Function('module', 'exports', 'require', code)(module, module.exports, req);
  return module.exports;
}

const LATIN_OK = /DHARA|SOS|WhatsApp|Android|FIR|PIN|Amma/g;
const isTranslated = (s) => !/[A-Za-z]{2}/.test(s.replace(LATIN_OK, ''));

test('with the app closed, the last chosen language is used', async () => {
  phone.clear();
  await load('src/lang/outside.ts').rememberAppLang('te');
  const { lang, say } = await load('src/lang/outside.ts').outsideWords();
  assert.equal(lang, 'te');
  assert.ok(isTranslated(say('Are you okay?')));
});

test('English and unknown languages stay as written', async () => {
  for (const code of ['en', 'xx']) {
    phone.set('dhara.lang.outside.v1', code);
    const { say } = await load('src/lang/outside.ts').outsideWords();
    assert.equal(say('Are you okay?'), 'Are you okay?');
  }
});

test('the trip card, its progress line and the check-in texts are translated', async () => {
  const live = load('src/women/headOutLiveText.ts');
  const due = new Date(2026, 11, 24, 19, 30).getTime();
  const near = { near: true, dueAtMs: due };
  const texts = [
    live.liveNotificationText({ startDistM: 9000, leftM: 6200, speedMps: 8, arrivalRadiusM: 200, etaSec: 720 }),
    live.liveNotificationText({ startDistM: 9000, leftM: 600, speedMps: 8, arrivalRadiusM: 200, etaSec: 4000 }),
    live.liveNotificationText({ startDistM: 9000, leftM: 100, speedMps: 8, arrivalRadiusM: 200 }),
    live.checkinStageText({ ...near, nowMs: due - 60_000 }),
    live.checkinStageText({ near: false, dueAtMs: due, nowMs: due - 60_000, leftText: '6.2 km to go · about 12 min' }),
    live.checkinStageText({ ...near, nowMs: due + 1000 }),
    live.checkinStageText({ ...near, nowMs: due + 600_000 }),
    live.checkinStageText({ ...near, nowMs: due + 1000, autoNotify: false }),
    live.deadlineAlertText({ dueAtMs: due, graceMin: 2 }),
    live.deadlineAlertText({ dueAtMs: due, graceMin: 2, autoNotify: false }),
  ];
  for (const code of ['hi', 'te', 'ta', 'kn', 'ml', 'mr', 'bn', 'gu', 'pa', 'or', 'as', 'ne', 'ur', 'sd', 'mai', 'kok', 'sa', 'doi', 'ks', 'brx', 'mni', 'sat']) {
    phone.set('dhara.lang.outside.v1', code);
    const { say } = await load('src/lang/outside.ts').outsideWords();
    for (const t of texts) {
      for (const line of [t.title, t.body]) {
        const shown = say(line).replace(/\b(AM|PM)\b/g, '');
        assert.ok(isTranslated(shown), `${code}: ${line} -> ${shown}`);
      }
      assert.equal(say(t.body).split('\n')[0].includes('●'), t.body.includes('●'));
    }
  }
});

test('every fixed notification line and button in the code has a translation', () => {
  const files = ['src/women/headOutJourneyAlerts.ts', 'src/women/headOutBgTracking.ts', 'src/familyJourney/ongoing.ts',
    'src/trustedCircle/inviteNotification.ts', 'src/push.ts'];
  const { translate } = load('src/lang/translate.ts');
  let seen = 0;
  for (const f of files) {
    for (const m of fs.readFileSync(path.join(root, f), 'utf8').matchAll(/\bsay\((?:'([^']+)'|"([^"]+)")\)/g)) {
      seen += 1;
      const en = m[1] ?? m[2];
      for (const code of ['hi', 'te', 'ta', 'kn', 'ml', 'mr', 'bn', 'gu', 'pa', 'or', 'as', 'ne', 'ur', 'sd', 'mai', 'kok', 'sa', 'doi', 'ks', 'brx', 'mni', 'sat']) assert.notEqual(translate(en, code), en, `${code} is missing: ${en}`);
    }
  }
  assert.ok(seen > 25, `only ${seen} lines found`);
});
