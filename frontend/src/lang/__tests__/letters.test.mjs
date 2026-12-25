// Lines in an Indian script get fonts that have their letters.
// node --test src/lang/__tests__/letters.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const nodeRequire = createRequire(path.join(root, 'package.json'));
const { code } = nodeRequire('@babel/core').transformSync(
  fs.readFileSync(path.join(root, 'src/lang/letters.ts'), 'utf8'),
  {
    filename: 'letters.ts', babelrc: false, configFile: false,
    presets: [nodeRequire.resolve('@babel/preset-typescript')],
    plugins: [nodeRequire.resolve('@babel/plugin-transform-modules-commonjs')],
  },
);
const module = { exports: {} };
new Function('module', 'exports', code)(module, module.exports);
const { letterFamily, letterStyle } = module.exports;

test('each script gets its own font, English keeps its own', () => {
  assert.equal(letterFamily('సేఫ్ జర్నీ 112'), 'HindGuntur');
  assert.equal(letterFamily('मदद चाहिए'), 'Hind');
  assert.equal(letterFamily('Head Out ₹99'), null);
  assert.equal(letterFamily('உதவி'), 'HindMadurai');
  assert.equal(letterFamily('ಸಹಾಯ'), 'AnekKannada');
  assert.equal(letterFamily('സഹായം'), 'AnekMalayalam');
  assert.equal(letterFamily('সাহায্য'), 'HindSiliguri');
  assert.equal(letterFamily('મદદ'), 'HindVadodara');
  assert.equal(letterFamily('ਮਦਦ'), 'AnekGurmukhi');
  assert.equal(letterFamily('ସାହାଯ୍ୟ'), 'AnekOdia');
  assert.equal(letterFamily('সহায় ৰাখক'), 'HindSiliguri');
  assert.equal(letterFamily('توهان ٺيڪ آهيو؟'), 'NotoSansArabic');
  assert.equal(letterFamily('مدد'), 'NotoSansArabic');
  assert.equal(letterFamily("नोंथांनि मोनथाय"), 'Hind');
  assert.equal(letterFamily('মতেং দরকার'), 'HindSiliguri');
  assert.equal(letterFamily('ᱜᱚᱲᱚ ᱞᱟᱹᱠᱛᱤ'), 'NotoSansOlChiki');
});

test('the weight is kept, from the font name or from fontWeight', () => {
  assert.equal(letterStyle('HindGuntur', { fontFamily: 'Fraunces_600SemiBold' }).fontFamily, 'HindGunturSemiBold');
  assert.equal(letterStyle('Hind', { fontFamily: 'InterBold' }).fontFamily, 'HindBold');
  assert.equal(letterStyle('Hind', { fontFamily: 'Inter', fontWeight: '500' }).fontFamily, 'HindMedium');
  assert.equal(letterStyle('HindGuntur', {}).fontFamily, 'HindGuntur');
});

test('lines get room for vowel signs, and no letter spacing', () => {
  const s = letterStyle('HindGuntur', { fontSize: 17, lineHeight: 21, letterSpacing: 1.2 });
  assert.equal(s.lineHeight, 26);
  assert.equal(s.letterSpacing, 0);
  assert.equal(letterStyle('Hind', { fontSize: 14, lineHeight: 30 }).lineHeight, 30);
  assert.equal('lineHeight' in letterStyle('Hind', { fontSize: 14 }), false);
});

test('the Arabic font always gets a line height, as its own is twice the size of the letters', () => {
  assert.equal(letterStyle('NotoSansArabic', { fontSize: 20 }).lineHeight, 30);
});

test('small Telugu text goes up one step, Hindi stays', () => {
  assert.equal(letterStyle('HindGuntur', { fontSize: 12, lineHeight: 16 }).fontSize, 13);
  assert.equal(letterStyle('HindGuntur', { fontSize: 14 }).fontSize, undefined);
  assert.equal(letterStyle('Hind', { fontSize: 12 }).fontSize, undefined);
});

test('every font used is loaded and in the repo', () => {
  const hook = fs.readFileSync(path.join(root, 'src/hooks/use-app-fonts.ts'), 'utf8');
  for (const family of ['Hind', 'HindGuntur', 'HindMadurai', 'AnekKannada', 'AnekMalayalam', 'HindSiliguri', 'HindVadodara', 'AnekGurmukhi', 'AnekOdia']) {
    for (const face of ['', 'Medium', 'SemiBold', 'Bold']) {
      const m = hook.match(new RegExp(`\\b${family}${face}: require\\("\\.\\./\\.\\./(assets/fonts/[^"]+)"\\)`));
      assert.ok(m, `${family}${face} is loaded`);
      assert.ok(fs.existsSync(path.join(root, m[1])), m[1]);
    }
  }
});
