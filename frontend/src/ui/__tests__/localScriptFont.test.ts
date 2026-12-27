import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 11 Dec (Callistus): Indian-script / Arabic-script text on the phone uses the
// phone's own font (which has those letters) with room for tall vowel signs.
const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');

test('Text wrapper swaps the font for local-script text', () => {
  const src = read('src/ui/fontScaleCap.ts');
  assert.match(src, /name === 'Text' && hasLocalScript\(\(props as any\)\.children\)/);
  assert.match(src, /out\.fontFamily = w >= 700 \? 'sans-serif' : w >= 500 \? 'sans-serif-medium' : 'sans-serif'/);
  assert.match(src, /Math\.ceil\(out\.fontSize \* 1\.45\)/);
  // SemiBold must be checked before Bold, or 600 text turns bold.
  assert.ok(src.indexOf('/SemiBold/i') < src.indexOf('if (/Bold/i'));
});

test('state and language names use each place\'s own script', () => {
  const st = read('src/indianStates.ts');
  assert.match(st, /code: 'GA', name: 'Goa', native: 'गोंय'/);
  assert.match(st, /code: 'JK', name: 'Jammu & Kashmir', native: 'جموں و کشمیر'/);
  assert.match(st, /code: 'LD', name: 'Lakshadweep', native: 'ലക്ഷദ്വീപ്'/);
  const py = read('../backend/states.py');
  assert.match(py, /"code": "GA", "name": "Goa", "native": "गोंय"/);
});
