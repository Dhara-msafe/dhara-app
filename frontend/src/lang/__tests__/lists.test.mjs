// The web app downloads one word list at a time (lists.web.ts); phones carry all (lists.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const files = fs.readdirSync(new URL('../words/', import.meta.url)).filter((f) => /^[a-z]{2,3}\.json$/.test(f)).sort();

test('every word list is offered on phones and on the web', () => {
  const used = (code) => [...code.matchAll(/\.\/words\/(\w+\.json)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(used(read('lists.ts')), files);
  assert.deepEqual(used(read('lists.web.ts')), files);
  for (const [, code, file] of read('lists.web.ts').matchAll(/^ {2}(\w+): \(\) => import\('\.\/words\/(\w+)\.json'\)/gm)) assert.equal(code, file);
});

test('the web build does not pull in all the lists at once', () => {
  assert.doesNotMatch(read('lists.web.ts'), /^import /m);
  assert.doesNotMatch(read('translate.ts'), /words\/\w+\.json/);
});
