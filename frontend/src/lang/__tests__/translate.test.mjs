// node --test src/lang/__tests__/translate.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const require = createRequire(path.join(root, 'package.json'));
const babel = require('@babel/core');
const words = (code) => JSON.parse(fs.readFileSync(path.join(root, `src/lang/words/${code}.json`), 'utf8'));

function load(name) {
  const file = path.join(root, `src/lang/${name}.ts`);
  const { code } = babel.transformSync(fs.readFileSync(file, 'utf8'), {
    filename: file, babelrc: false, configFile: false,
    presets: [require.resolve('@babel/preset-typescript')],
    plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')],
  });
  const module = { exports: {} };
  const need = (id) => (id.endsWith('.json') ? createRequire(file)(id) : load(path.basename(id)));
  new Function('module', 'exports', 'require', code)(module, module.exports, need);
  return module.exports;
}
const { translate, translateLabel, translateLines } = load('translate');

test('known lines change, English and unknown lines do not', () => {
  assert.equal(translate('Sign in', 'te'), words('te')['Sign in']);
  assert.equal(translate('Sign in', 'en'), 'Sign in');
  assert.equal(translate('Sign in', 'xx'), 'Sign in');
  assert.equal(translate('The landlord kept my deposit.', 'hi'), 'The landlord kept my deposit.');
});

test('curly quotes, spacing and outer spaces do not matter', () => {
  assert.equal(translate("Women's Shield", 'te'), translate('Women\u2019s Shield', 'te'));
  assert.equal(translate(' Sign in ', 'hi'), ` ${words('hi')['Sign in']} `);
});

test('a number in front, a sign at the end, and "Title — Button" are kept around the words', () => {
  const te = words('te');
  assert.equal(translate('1. Call 1930 now', 'te'), `1. ${te['Call 1930 now']}`);
  assert.equal(translate('Change PIN ›', 'te'), `${te['Change PIN']} ›`);
  assert.equal(translate('Trusted circle — Manage', 'te'), `${te['Trusted circle']} — ${te.Manage}`);
  assert.equal(translate('Trusted circle — something else', 'te'), 'Trusted circle — something else');
  assert.equal(translate('1. Go to the nearest court', 'te'), '1. Go to the nearest court');
});

test('names are kept inside a translated line', () => {
  const shown = translate('Welcome, Ravi $& Kumar', 'te');
  assert.ok(shown.includes('Ravi $& Kumar'));
  assert.notEqual(shown, 'Welcome, Ravi $& Kumar');
});

test('English keeps its own name, so anyone can find it on the language screen', () => {
  for (const code of ['hi', 'te', 'ta', 'kn', 'ml', 'mr', 'bn', 'gu', 'pa', 'or', 'as', 'ne', 'ur', 'sd', 'mai', 'kok', 'sa', 'doi', 'ks', 'brx', 'mni', 'sat']) assert.equal(translate('English', code), 'English');
});

test('a short line with a changing part does not touch ordinary sentences', () => {
  assert.notEqual(translate('Call Priya Sharma', 'te'), 'Call Priya Sharma');
  assert.notEqual(translate('From Aditi Kumar', 'hi'), 'From Aditi Kumar');
  assert.notEqual(translate('10 min', 'hi'), '10 min');
  for (const code of ['hi', 'te', 'ta', 'kn', 'ml', 'mr', 'bn', 'gu', 'pa', 'or', 'as', 'ne', 'ur', 'sd', 'mai', 'kok', 'sa', 'doi', 'ks', 'brx', 'mni', 'sat']) {
    for (const line of ['From the date of the notice, you have 15 days.', 'Call your bank and block the card', 'To file a case, visit the court']) {
      assert.equal(translate(line, code), line);
    }
  }
});

test('a language code from outside the list never throws', () => {
  for (const code of ['', 'constructor', '__proto__']) assert.equal(translate('Sign in', code), 'Sign in');
});

for (const code of ['hi', 'te', 'ta', 'kn', 'ml', 'mr', 'bn', 'gu', 'pa', 'or', 'as', 'ne', 'ur', 'sd', 'mai', 'kok', 'sa', 'doi', 'ks', 'brx', 'mni', 'sat']) {
  test(`${code}: every line is filled in and keeps its {0} slots`, () => {
    for (const [en, out] of Object.entries(words(code))) {
      assert.ok(out.trim(), en);
      const slots = (s) => [...new Set(s.match(/\{\d\}/g) || [])].sort().join();
      assert.equal(slots(out), slots(en), en);
    }
  });
}

test('the spoken label of a card is changed part by part, or not at all', () => {
  assert.equal(translateLabel('Theft. Stolen items, BNS 303–310', 'te'), 'దొంగతనం. పోయిన వస్తువులు, BNS 303–310');
  assert.equal(translateLabel('Theft. A line nobody translated', 'te'), 'Theft. A line nobody translated');
});

test('an unused react-native import does not take a used one away with it', () => {
  const file = path.join(root, 'app/complaints.tsx');
  const { code } = babel.transformFileSync(file, { caller: { name: 'metro', platform: 'web', bundler: 'metro' } });
  assert.match(code, /exports\/ScrollView/);
});

test('babel sends react-native Text to the translated one, and keeps the rest', () => {
  const run = (rel, code) => babel.transformSync(code, {
    filename: path.join(root, rel), babelrc: false, configFile: false,
    plugins: [path.join(root, 'scripts/babel-app-language.js')],
  }).code;
  const screen = run('app/women/x.js', "import { View, Text as T } from 'react-native';");
  assert.match(screen, /import \{ View \} from ['"]react-native['"]/);
  assert.match(screen, /import \{ Text as T \} from ['"]\.\.\/\.\.\/src\/lang\/components['"]/);
  assert.doesNotMatch(run('src/lang/components.js', "import { Text } from 'react-native';"), /lang\/components/);
  assert.doesNotMatch(run('node_modules/p/i.js', "import { Text } from 'react-native';"), /lang\/components/);
});

test('names and lists inside a line are joined the way the language does it', () => {
  assert.equal(translate('Notice written on 5 Dec', 'hi'), '5 दिसंबर को लिखा नोटिस');
  assert.equal(translate('⚖️ Type: Theft, Robbery', 'te'), '⚖️ ఏ రకం: దొంగతనం, దోపిడీ');
  assert.equal(translate('Asha and Ravi', 'te'), 'Asha and Ravi', 'two names alone are left as they are');
});

test('a police complaint message is changed line by line, never the person\'s own words', () => {
  const message = '📍 Where: Near the temple, Guntur\n\nHe took my bag and ran.\n\nIs that correct?';
  assert.equal(translateLines(message, 'te'), '📍 ఎక్కడ: Near the temple, Guntur\n\nHe took my bag and ran.\n\nఇది కరెక్టేనా?');
  assert.equal(translateLines(message, 'en'), message);
});

test('our own lines joined with a dot or a comma are all changed', () => {
  assert.equal(translate('Criminal Law, Family Law', 'te'), 'క్రిమినల్ లా, ఫ్యామిలీ లా');
  assert.equal(translate('Theft · Robbery', 'te'), 'దొంగతనం · దోపిడీ');
  assert.doesNotMatch(translate('Theft · Robbery, step 5 of 6', 'te'), /[a-z]/);
  assert.equal(translate('Theft · My own words', 'te'), 'Theft · My own words');
});

test('a spoken button label is changed on both sides of the colon', () => {
  for (const code of ['te', 'ta', 'kn', 'ml']) {
    assert.doesNotMatch(translate('Change: Your details', code), /[a-z]/);
    assert.doesNotMatch(translate('Speak: Where might Asha have gone?', code).replace('Asha', ''), /[a-z]/);
    assert.doesNotMatch(translate('Where might the person have gone?', code), /[a-z]/);
  }
  assert.equal(translate('Change: my red bag', 'te'), 'Change: my red bag');
});

test('what a screen reader says on switches, icons and views is changed too', () => {
  const run = (code) => babel.transformSync(code, {
    filename: path.join(root, 'app/x.js'), babelrc: false, configFile: false,
    plugins: [require.resolve('@babel/plugin-syntax-jsx'), path.join(root, 'scripts/babel-app-language.js')],
  }).code;
  const out = run("import { Switch } from 'react-native'; const a = <Switch accessibilityLabel=\"Light mode\" />;");
  assert.match(out, /import \{ spoken as _spoken \} from ['"]\.\.\/src\/lang\/spoken['"]/);
  assert.match(out, /accessibilityLabel=\{_spoken\("Light mode"\)\}/);
  assert.doesNotMatch(run("import { Text } from 'react-native'; const a = <Text accessibilityLabel=\"x\" />;"), /spoken/);
});

test('dates show the month in the language, only in our own lines', () => {
  assert.equal(translate('24 Dec 2026', 'te'), '24 డిసెంబర్ 2026');
  assert.equal(translate('Theft · 3 May', 'hi'), 'चोरी · 3 मई');
  assert.equal(translate('He came on 24 Dec 2026', 'te'), 'He came on 24 Dec 2026');
});

test('the complaint summary has its labels in the language and the answers as written', () => {
  for (const code of ['te', 'pa', 'or', 'as', 'ne']) {
    const w = words(code);
    const story = 'Two men took my phone near the bus stand';
    assert.equal(
      translateLines(`💬 What happened: ${story}\n⚠️ Force or threat used: yes\n📝 Mobile: 98 (from your profile)\n📋 Law sections suggested:`, code),
      `💬 ${w['What happened']}: ${story}\n⚠️ ${w['Force or threat used']}: ${w.yes}\n📝 ${w.Mobile}: 98 (${w['from your profile']})\n📋 ${w['Law sections suggested']}:`,
    );
    assert.equal(translateLines('📝 Complainant: Asha (from your profile)', code), `📝 ${w.Complainant}: Asha (${w['from your profile']})`);
    assert.equal(translateLines('📝 My own note: yes', code), '📝 My own note: yes');
  }
});

test('the arrow at the end of a line points forward in Urdu too', () => {
  assert.equal(translate('Sign in →', 'ur'), `${words('ur')['Sign in']} ←`);
  assert.equal(translate('Sign in →', 'hi'), `${words('hi')['Sign in']} →`);
});

test('a line that says which button to tap uses the words on that button', () => {
  const plain = (s) => s.replace(/[’‘'"“”.।۔᱾\s]/g, '');
  const codes = fs.readdirSync(path.join(root, 'src/lang/words')).map((f) => f.replace('.json', '')).filter((c) => c !== 'districts');
  assert.equal(codes.length, 22);
  for (const code of codes) {
    const w = words(code);
    assert.equal(w.OK, 'OK', code);
    for (const [line, said] of Object.entries(w)) {
      if (/\btap(ped)? OK\b/i.test(line)) assert.match(said, /OK/, `${code}: ${line}`);
      // The name of a menu on the phone, which many of these languages do not have there.
      if (line.includes('"Allow all the time"')) assert.match(said, /Allow all the time/, `${code}: ${line}`);
      for (const button of ["I'm safe", 'Resend code', 'Done']) {
        if (new RegExp(`\\b[Tt]ap ["“]?${button}\\b`).test(line)) {
          assert.ok(plain(said).includes(plain(w[button])), `${code}: ${line} => ${said}`);
        }
      }
    }
  }
});

test('a line that says something is on does not use the word for off', () => {
  for (const code of fs.readdirSync(path.join(root, 'src/lang/words')).map((f) => f.replace('.json', '')).filter((c) => c !== 'districts')) {
    const w = words(code);
    const last = (s) => s.split(/\s+/).filter((x) => !w['Location is on'].split(/\s+/).includes(x));
    const off = last(w['Location is off']);
    assert.ok(off.length, code);
    for (const x of off) assert.ok(!w["Your phone's GPS is switched on"].split(/\s+/).includes(x), `${code}: ${x}`);
  }
});
