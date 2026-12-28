// 28 Dec 2026 (Callistus): no Pro option for now, the whole app is free and
// Ask has no question limit. Nothing about Pro may show unless the build
// switch EXPO_PUBLIC_PRO_UPGRADE_ENABLED is on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('the switch is off in every phone build', () => {
  assert.doesNotMatch(read('eas.json'), /EXPO_PUBLIC_PRO_UPGRADE_ENABLED"\s*:\s*"true"/);
});

test('Pro marks, plan row and question counter need the switch', () => {
  assert.match(read('app/(tabs)/index.tsx'), /const isPro = PRO_UPGRADE_ENABLED && !!user\?\.is_pro;/);
  assert.match(read('app/(tabs)/index.tsx'), /PRO_UPGRADE_ENABLED && m\.role === 'assistant' && m\.mode === 'pro'/);
  assert.match(read('app/(tabs)/me.tsx'), /\{PRO_UPGRADE_ENABLED && user\?\.is_pro && <View style=\{styles\.proPill\}>/);
  assert.match(read('app/my-data.tsx'), /\{PRO_UPGRADE_ENABLED && <DataRow label="Your plan"/);
  const settings = read('app/(tabs)/settings.tsx');
  assert.match(settings, /\{PRO_UPGRADE_ENABLED && user\?\.is_pro && \(\s*<View testID="profile-pro-badge"/);
  assert.match(settings, /\{PRO_UPGRADE_ENABLED && \(<>\s*<Text style=\{styles\.section\}>Today&apos;s free usage/);
});

test('payment pages send people to Home', () => {
  for (const p of ['upgrade', 'pay-upi']) {
    assert.match(read(`app/${p}.tsx`), /return PRO_UPGRADE_ENABLED \? <\w+Screen \/> : <Redirect href="\/\(tabs\)\/home" \/>;/, p);
  }
});

test('Ask no longer says the free questions are used up', () => {
  assert.doesNotMatch(read('app/(tabs)/index.tsx'), /used all your free questions/);
});
