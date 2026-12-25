/** Visitor help: every line exists in all 12 visitor languages, and the facts stay right. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const words = (code) => JSON.parse(read(`src/visitor/words/${code}.json`));
const session = read('src/visitor/session.ts');
const block = (src, from, to) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)));

const LANGS = [...block(session, 'TOURIST_LANGUAGES', '];').matchAll(/code: '(\w+)'/g)].map((m) => m[1]);
const en = words('en');
const phrases = words('officer-phrases');
const screens = readdirSync(join(root, 'app/visitor')).map((f) => read(`app/visitor/${f}`)).join('\n')
  + ['ui.tsx', 'EmbassyCard.tsx', 'PickerSheet.tsx', 'stateRules.ts'].map((f) => read(`src/visitor/${f}`)).join('\n');

test('all 12 visitor languages have every line, with the same {0} and numbers', () => {
  assert.equal(LANGS.length, 12);
  for (const code of LANGS) {
    const w = words(code);
    assert.deepEqual(Object.keys(w), Object.keys(en), code);
    for (const [key, line] of Object.entries(w)) {
      assert.ok(line.trim(), `${code}.${key} is empty`);
      assert.equal(line.includes('{0}'), en[key].includes('{0}'), `${code}.${key}`);
      for (const n of en[key].match(/\b(112|1930|1363|2025|2026|180|15|30|29|11|18|25|24)\b/g) || []) {
        assert.ok(line.includes(n), `${code}.${key} lost ${n}`);
      }
    }
  }
});

test('no visitor language still shows a whole English sentence', () => {
  for (const code of LANGS.filter((c) => c !== 'en')) {
    for (const [key, line] of Object.entries(words(code))) {
      if (en[key].split(' ').length > 3) assert.notEqual(line, en[key], `${code}.${key}`);
    }
  }
});

test('every key a screen uses exists, and every key is used', () => {
  const used = new Set([...screens.matchAll(/'([a-z][A-Za-z0-9]*)'/g)].map((m) => m[1]));
  for (const m of screens.matchAll(/\bt\('(\w+)'/g)) assert.ok(m[1] in en, m[1]);
  for (const m of screens.matchAll(/VisitorPage t=\{t\} title="(\w+)"/g)) { used.add(m[1]); assert.ok(m[1] in en, m[1]); }
  const unused = Object.keys(en).filter((k) => !/^(lang|c|ph)_/.test(k) && !used.has(k));
  assert.deepEqual(unused, []);
});

test('the officer lines exist for every state language, and are not left in Hindi', () => {
  const codes = new Set([...block(session, 'const ENGLISH_LANG', 'export function getStateLocalLang').matchAll(/code: '(\w+)'/g)].map((m) => m[1]));
  codes.add('hi');
  for (const code of codes) {
    assert.ok(phrases[code], code);
    for (const id of ['help', 'police', 'pass', 'visa', 'fraud']) {
      assert.ok(phrases[code][id], `${code}.${id}`);
      if (code !== 'hi') assert.notEqual(phrases[code][id], phrases.hi[id], `${code}.${id}`);
    }
    for (const lang of LANGS) assert.ok(words(lang)[`lang_${code}`], `${lang}.lang_${code}`);
  }
});

test('all 28 states and 8 union territories can be picked', () => {
  const states = [...block(session, 'INDIAN_STATES', '];').matchAll(/code: '(\w+)', name: '([^']+)'/g)];
  assert.equal(states.length, 36);
  assert.equal(new Set(states.map((s) => s[1])).size, 36);
  for (const n of ['Sikkim', 'Jharkhand', 'Chhattisgarh', 'Ladakh', 'Puducherry']) assert.ok(states.some((s) => s[2] === n), n);
});

test('every embassy has a country name in every language', () => {
  const keys = [...block(read('src/visitor/embassies.ts'), 'EMBASSIES = {', '} as const').matchAll(/^ {2}(\w+): '\+91 11 \d{4} \d{4}'/gm)].map((m) => m[1]);
  assert.equal(keys.length, 14);
  for (const lang of LANGS) for (const k of keys) assert.ok(words(lang)[`c_${k}`], `${lang}.c_${k}`);
});

test('visa facts: the 2025 Act, not the repealed 1946 Act', () => {
  assert.match(en.v4b, /Immigration and Foreigners Act, 2025/);
  assert.ok(!JSON.stringify(en).includes('1946'));
  const visa = read('app/visitor/visa-frro.tsx');
  for (const amount of ['₹10,000', '₹20,000', '₹50,000', '₹1,00,000', '₹3,00,000']) assert.ok(visa.includes(amount), amount);
});

test('messages are on the screen, never in Alert (empty in a browser)', () => {
  assert.ok(!/\bAlert\b/.test(screens.replace(/^\s*(\*|\/\/).*$/gm, '')));
});

test('where the dialler cannot open there is a plain note, not a call button', () => {
  const ui = read('src/visitor/ui.tsx');
  assert.match(ui, /const real = shouldDispatch\('dialler'\);/);
  assert.match(ui, /\{real && \(\s*<Btn/);
  assert.match(ui, /t\('dialWeb', number\)/);
});

test('the fixed officer lines never use up a free question', () => {
  assert.match(read('src/visitor/ui.tsx'), /playVoice\(officerPhrase\(phrase, voice\), voice, token, 'fixed_screen'\)/);
});

test('the interpreter is open on the web and keeps the turn before it speaks', () => {
  assert.ok(!read('src/preview/comingSoon.ts').includes('/visitor/interpreter'));
  const src = read('app/visitor/interpreter.tsx');
  assert.ok(src.includes('const session = useVisitorSessionOrRedirect();'));
  assert.ok(src.indexOf('setTurns((prev)') < src.indexOf('speakTurn(turn, turns.length, false)'));
});

test('state rules: official permit list, dry states and helplines', () => {
  const rules = read('src/visitor/stateRules.ts');
  const of = (name) => Object.fromEntries([...block(rules, `const ${name}`, '};').matchAll(/(\b[A-Z]{2}): '([^']+)'/g)].map((m) => [m[1], m[2]]));
  const permit = of('PERMIT');
  const by = (key) => Object.keys(permit).filter((s) => permit[s] === key).sort().join();
  assert.equal(by('permAll'), 'AR,MN,MZ,NL,SK');
  assert.equal(by('permPart'), 'HP,JK,LA,RJ,UK');
  assert.deepEqual(of('ALCOHOL'), { BR: 'alcBan', MZ: 'alcBan', NL: 'alcBan', GJ: 'alcGJ', LD: 'alcLD' });
  const codes = new Set([...block(session, 'INDIAN_STATES', '];').matchAll(/code: '(\w+)', name/g)].map((m) => m[1]));
  const police = [...block(rules, 'const TOURIST_POLICE', ']);').matchAll(/'([A-Z]{2})'/g)].map((m) => m[1]);
  assert.equal(police.length, 15);
  for (const s of [...Object.keys(permit), ...police, ...Object.keys(of('TOURISM_NUMBER'))]) assert.ok(codes.has(s), s);
  assert.match(rules, /womensHelpline: state !== 'WB'/);
});

test('an insult and a long speech get their own message, and reported swear words stay silent', () => {
  const src = read('app/visitor/interpreter.tsx');
  assert.match(src, /e\?\.insult\) return 'insult'/);
  assert.match(src, /status === 413\) return 'tooLong'/);
  assert.match(src, /if \(turn\.speak\) speakTurn/);
  assert.match(src, /'__transcribe_failed__'\) && e\?\.status === 400\)\) return 'notHeard'/);
});
