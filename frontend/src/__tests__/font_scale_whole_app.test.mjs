import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const rd = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('whole app follows phone font size up to 1.2x', () => {
  assert.match(rd('../ui/fontScaleCap.ts'), /APP_FONT_SCALE_CAP = 1\.2;/);
});

test('tab bar and header are not scaled a second time', () => {
  for (const f of ['../components/AppTabBar.tsx', '../components/dhara/ScreenHeader.tsx']) {
    assert.doesNotMatch(rd(f), /useFontScale\(/);
  }
});
