import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('Use my current location moves the pin and map even when location is already allowed', () => {
  const s = read('../../app/women/head-out/destination.tsx');
  assert.match(s, /if \(live\.point\) pinAtLivePosition\(live\.point\);/);
  assert.match(s, /else pendingUseLiveRef\.current = true;/);
  assert.match(s, /onLocateMe=\{locateMe\}/);
  assert.match(s, /followUserKey=\{followUserKey\}/);
});

test('both map pickers show the round my-location button', () => {
  for (const f of ['../women/DestinationMapPicker.tsx', '../women/DestinationMapPicker.web.tsx']) {
    const s = read(f);
    assert.match(s, /<LocateMeButton/, f);
    assert.match(s, /onLocateMe\(\)/, f);
  }
  assert.match(read('../women/LocateMeButton.tsx'), /accessibilityLabel="Go to my location"/);
});
