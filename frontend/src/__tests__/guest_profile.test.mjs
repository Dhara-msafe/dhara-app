// Guests: no made-up email on screen, no alert button the server refuses, and a question before sign-out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test("a guest's made-up email is never shown", () => {
  for (const p of ['app/(tabs)/me.tsx', 'app/(tabs)/settings.tsx', 'app/edit-profile.tsx', 'app/my-data.tsx']) {
    assert.match(read(p), /user\?\.is_guest \? GUEST_EMAIL_TEXT : (user\?|profile)\.email/, p);
  }
});

test('silent alert tells a guest first and hides the send button', () => {
  const s = read('app/women/silent-alert.tsx');
  assert.match(s, /\{!guest && <Pressable testID="alert-send"/);
  assert.match(s, /testID="alert-guest-card"/);
  assert.match(s, /testID="alert-guest-call-112"/);
  assert.ok(s.indexOf('alert-guest-card') < s.indexOf('silent-alert-message'));
});

test('a guest is asked before signing out on Me', () => {
  const s = read('app/(tabs)/me.tsx');
  assert.match(s, /if \(!user\?\.is_guest\) return go\(\);\s*crossAlert\('Sign out\?', GUEST_SIGN_OUT_TEXT/);
  assert.match(s, /onPress=\{signOut\} testID="me-signout"/);
});
