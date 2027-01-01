/** Permissions are asked when a feature is used, never at set-up; plus the emergency position helpers. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { pickEmergencyFix, LAST_KNOWN_MAX_AGE_MS } from '../core.ts';

test('emergency fix: a fresh fix always wins', () => {
  const fresh = { timestamp: 1000 }, last = { timestamp: 900 };
  assert.deepEqual(pickEmergencyFix(fresh, last, 2000), { point: fresh, stale: false });
});

test('emergency fix: falls back to a recent last-known position', () => {
  const last = { timestamp: 10_000 };
  assert.deepEqual(pickEmergencyFix(null, last, 10_000 + 60_000), { point: last, stale: true });
});

test('emergency fix: an old last-known position is not shared', () => {
  const last = { timestamp: 0 };
  assert.equal(pickEmergencyFix(null, last, LAST_KNOWN_MAX_AGE_MS + 1), null);
});

test('emergency fix: nothing at all gives null', () => {
  assert.equal(pickEmergencyFix(null, null, 5), null);
});

test('nothing is asked between the privacy notice and the first screen', () => {
  assert.equal(existsSync('app/permissions-setup.tsx'), false);
  const consent = readFileSync('app/consent.tsx', 'utf8');
  assert.doesNotMatch(consent, /permissions-setup|expo-audio|expo-location|expo-notifications|expo-image-picker/);
});

test('picking a trusted contact on Android needs no contacts permission', () => {
  const app = JSON.parse(readFileSync('app.json', 'utf8')).expo;
  assert.ok(app.android.blockedPermissions.includes('android.permission.READ_CONTACTS'));
});
