// Urdu, Sindhi and Kashmiri screens are laid out from the right.
// node --test src/lang/__tests__/direction.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const nodeRequire = createRequire(path.join(root, 'package.json'));
const babel = nodeRequire('@babel/core');

function build(source, platform, file = 'app/some-screen.tsx') {
  return babel.transformSync(source, {
    filename: path.join(root, file), babelrc: false, configFile: false, caller: { name: 'metro', platform },
    parserOpts: { plugins: ['jsx', 'typescript'] },
    plugins: [path.join(root, 'scripts/babel-app-language.js')],
  }).code;
}

test('on the web, left and right in styles are where a line starts and ends', () => {
  const out = build("const s = { marginLeft: gap, left: 0, right: -8, borderTopLeftRadius: 4, textAlign: 'right' };", 'web');
  for (const want of ['marginStart: gap', 'start: 0', 'end: -8', 'borderTopStartRadius: 4', 'textAlign: "end"']) assert.ok(out.includes(want), want);
});

test('measured places, touch areas, drawings and phones keep left and right', () => {
  assert.ok(build('const s = { left: spot.x };', 'web').includes('left: spot.x'));
  assert.ok(build('const a = <Box hitSlop={{ left: 8 }} />;', 'web').includes('left: 8'));
  assert.ok(build('const s = { left: 8 };', 'web', 'src/guide/ScreenGuide.tsx').includes('left: 8'));
  assert.ok(build('const s = { left: 8, marginLeft: 2 };', 'android').includes('marginLeft: 2'));
});

test('screens get the icons that turn around', () => {
  assert.ok(build("import { Ionicons } from '@expo/vector-icons';", 'android').includes('../src/lang/icons'));
});

function direction(OS, lang, isRTL = false) {
  const calls = [];
  const I18nManager = { isRTL, allowRTL: (v) => calls.push(['allow', v]), forceRTL: (v) => calls.push(['force', v]) };
  const load = (name) => {
    const file = path.join(root, `src/lang/${name}.ts`);
    const { code } = babel.transformSync(fs.readFileSync(file, 'utf8'), {
      filename: file, babelrc: false, configFile: false,
      presets: [nodeRequire.resolve('@babel/preset-typescript')],
      plugins: [nodeRequire.resolve('@babel/plugin-transform-modules-commonjs')],
    });
    const module = { exports: {} };
    const need = (id) => (id === 'react-native' ? { Platform: { OS }, I18nManager }
      : id === './store' ? { getAppLang: () => lang } : load(path.basename(id)));
    new Function('module', 'exports', 'require', code)(module, module.exports, need);
    return module.exports;
  };
  return { ...load('direction'), calls };
}

test('back and forward arrows swap, other icons do not', () => {
  const ur = direction('web', 'ur');
  assert.equal(ur.iconForDirection('chevron-back'), 'chevron-forward');
  assert.equal(ur.iconForDirection('chevron-forward-outline'), 'chevron-back-outline');
  assert.equal(ur.iconForDirection('chevron-down'), 'chevron-down');
  assert.equal(ur.iconForDirection('mic'), 'mic');
  assert.equal(direction('web', 'hi').iconForDirection('chevron-back'), 'chevron-back');
});

test('a phone is told to turn only when the side changes', () => {
  const ur = direction('android', 'ur');
  ur.applyDirection('ur');
  assert.deepEqual(ur.calls, [['allow', true], ['force', true]]);
  assert.equal(ur.isRtlLayout(), false, 'the layout turns the next time the app opens');
  const hi = direction('android', 'hi');
  hi.applyDirection('hi');
  assert.deepEqual(hi.calls, []);
});
