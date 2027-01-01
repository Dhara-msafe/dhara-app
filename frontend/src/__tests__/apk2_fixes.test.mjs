// 14 Dec 2026: fixes from the owner's second APK test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), 'utf8');

function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (f === '__tests__' || f === 'node_modules') continue;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(f)) out.push(p);
  }
  return out;
}

test('1. no screen uses the native SafeAreaView (it added the status bar twice)', () => {
  const offenders = [...walk(join(root, 'app')), ...walk(join(root, 'src'))]
    .filter((p) => /import \{[^}]*\bSafeAreaView\b[^}]*\} from 'react-native-safe-area-context'/.test(readFileSync(p, 'utf8')));
  assert.deepEqual(offenders, []);
});

test('2. Head Out: starting the journey turns live sharing on, no Allow card needed', () => {
  const circle = read('app/women/head-out/circle.tsx');
  assert.match(circle, /locationConsent: true\b/);
  assert.match(circle, /testID="headout-recap-sharing"/);
  const index = read('app/women/head-out/index.tsx');
  assert.match(index, /autoConsentTried/);
  assert.match(index, /getBackgroundPermissionsAsync\(\)\)\.status === 'granted'/);
});

test('3. Trusted circle: one-tap Send invitation, Accepted badge, live location on by default', () => {
  const s = read('app/women/trusted-circle.tsx');
  assert.match(s, /Send invitation to \$\{ct\.name\}/);
  assert.match(s, /circle-accepted-\$\{ct\.id\}/);
  assert.match(s, /onPress=\{\(\) => sendInvite\(ct\)\}/);
  assert.match(s, /temp_location: true/);
  assert.match(s, /useFocusEffect/);
  assert.doesNotMatch(s, /stored only on this phone/);
});

test('4. Ask mic on the phone uses live words, with the old upload as backup', () => {
  const s = read('app/(tabs)/index.tsx');
  assert.match(s, /startNativeLiveDictation\(/);
  assert.match(s, /nativeLiveRef\.current = live;/);
  const app = JSON.parse(read('app.json'));
  assert.ok(app.expo.plugins.some((p) => Array.isArray(p) && p[0] === 'expo-speech-recognition'));
});

test('next APK talks to the AWS server', () => {
  const eas = JSON.parse(read('eas.json'));
  assert.equal(eas.build.production_apk.env.EXPO_PUBLIC_BACKEND_URL, 'https://api.askdhara.in');
});
