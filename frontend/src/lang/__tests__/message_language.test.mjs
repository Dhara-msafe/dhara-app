// node --test src/lang/__tests__/message_language.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const require = createRequire(path.join(root, 'package.json'));
const babel = require('@babel/core');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

/** Runs one of our TypeScript files, and the ones it needs, in plain Node. */
function load(name) {
  const file = path.join(root, `${name}.ts`);
  const { code } = babel.transformSync(fs.readFileSync(file, 'utf8'), {
    filename: file, babelrc: false, configFile: false,
    presets: [require.resolve('@babel/preset-typescript')],
    plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')],
  });
  const need = (id) => {
    if (id === 'react-native') return { Platform: { OS: 'web' } };
    if (id.includes('async-storage')) return { default: {} };
    const at = path.join(path.dirname(file), id);
    return id.endsWith('.json') ? JSON.parse(fs.readFileSync(at, 'utf8')) : load(path.relative(root, at));
  };
  const module = { exports: {} };
  new Function('module', 'exports', 'require', code)(module, module.exports, need);
  return module.exports;
}
const lang = load('src/messageLanguage');
const { inviteMessage } = load('src/referral');

test('starts with the language of the person sending, or English when it has no wording yet', () => {
  assert.equal(lang.startingMessageLanguage('te'), 'te');
  assert.equal(lang.startingMessageLanguage('fr'), 'en');
  assert.equal(lang.startingMessageLanguage(undefined), 'en');
});

test('a friend invite is written, and its link opens, in the picked language', () => {
  const link = 'https://api.askdhara.in/signup?ref=DH-7K4M-92QX';
  const te = inviteMessage('DH-7K4M-92QX', link, 'te');
  assert.match(te, /[\u0C00-\u0C7F]/);
  assert.ok(te.includes('DH-7K4M-92QX') && te.endsWith(`${link}&lang=te`), te);
  assert.match(inviteMessage('DH-7K4M-92QX', link, 'hi'), /[\u0900-\u097F]/);
  assert.ok(inviteMessage('DH-7K4M-92QX', link).endsWith(`Sign up with my Dhara ID DH-7K4M-92QX: ${link}`));
});

test('the client message has wording in every language', () => {
  const line = 'Please fill in your case details using this secure link:';
  assert.ok(read('app/intakes.tsx').includes(line));
  for (const code of ['hi', 'te', 'ta', 'kn', 'ml', 'mr', 'bn', 'gu', 'pa', 'or', 'as', 'ne', 'ur', 'sd', 'mai', 'kok', 'sa', 'doi', 'ks', 'brx', 'mni', 'sat']) assert.notEqual(lang.messageIn(line, code), line);
});

test('the language of a shared link is read back, and nothing else is accepted', () => {
  assert.equal(lang.linkIn('https://x.in/intake/abc', 'hi'), 'https://x.in/intake/abc?lang=hi');
  assert.equal(lang.linkIn('https://x.in/intake/abc', 'en'), 'https://x.in/intake/abc');
  assert.equal(lang.languageFromAddress('?ref=A&lang=te'), 'te');
  assert.equal(lang.languageFromAddress('?lang=xx'), null);
  assert.equal(lang.languageFromAddress(undefined), null);
});

test('the app offers the same languages as the server', () => {
  const python = read('../backend/services/lang_text.py');
  assert.match(python, /^MESSAGE_LANGUAGES = \("en", \*LANGUAGES\)$/m);
  const others = python.match(/^LANGUAGES\b[^=]*= [([]([^)\]]*)[)\]]/m)[1];
  assert.deepEqual(lang.MESSAGE_LANGUAGES.map((l) => l.code), ['en', ...[...others.matchAll(/"(\w+)"/g)].map((m) => m[1])]);
});

test('every place that writes to someone else asks for the language', () => {
  for (const file of ['app/women/trusted-circle.tsx', 'src/familyJourney/AddPersonSheet.tsx', 'app/intakes.tsx']) {
    assert.match(read(file), /<MessageLanguageChoice/, file);
  }
  for (const file of ['app/women/trusted-circle.tsx', 'app/women/head-out/circle.tsx', 'app/family-journey/contacts.tsx']) {
    assert.match(read(file), /<PersonLanguageRow/, file);
  }
  for (const file of ['app/(tabs)/me.tsx', 'app/intakes.tsx']) assert.match(read(file), /<MessageLanguageSheet/, file);
});
