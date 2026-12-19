// 18 Dec 2026 (Callistus): loud, clear alerts; WhatsApp "View live journey"
// opens the DHARA app when installed; circle shows who gets WhatsApp.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { liveLinkToAppPath, liveJourneyUrl } from '../guardianLiveLink.ts';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('live journey link maps into the app', () => {
  assert.equal(liveLinkToAppPath('/api/guardian/live/abcDEF123_-xyz'), '/guardian/live/abcDEF123_-xyz');
  assert.equal(liveLinkToAppPath('https://api.askdhara.in/api/guardian/live/abcDEF123_-xyz?x=1'), '/guardian/live/abcDEF123_-xyz');
  assert.equal(liveLinkToAppPath('/api/guardian/live/abcDEF123/data'), null);
  assert.equal(liveLinkToAppPath('/api/family/ok/abc'), null);
  assert.equal(liveJourneyUrl('https://api.askdhara.in/', 'abcDEF123'), 'https://api.askdhara.in/api/guardian/live/abcDEF123');
  assert.equal(liveJourneyUrl('https://x', 'bad token!'), '');
});

test('app link filter + native intent + screen exist', () => {
  assert.match(read('app.config.js'), /pathPrefix: "\/api\/guardian\/live"/);
  assert.match(read('app/+native-intent.tsx'), /liveLinkToAppPath\(path\)/);
  const s = read('app/guardian/live/[token].tsx');
  assert.match(s, /require\('react-native-webview'\)/);
  assert.match(s, /testID="guardian-live-screen"/);
});

test('urgent channel is loud', () => {
  const s = read('src/push.ts');
  assert.match(s, /setNotificationChannelAsync\('safety-urgent'/);
  assert.match(s, /AndroidImportance\.MAX/);
  assert.match(s, /lockscreenVisibility: Notifications\.AndroidNotificationVisibility\.PUBLIC/);
});

test('circle row says who gets WhatsApp', () => {
  const s = read('app/women/trusted-circle.tsx');
  assert.match(s, /Alerts: DHARA app \+ WhatsApp/);
  assert.match(s, /no WhatsApp number/);
});

// 19 Dec 2026: tapping a journey alert opens the same live page as WhatsApp.
test('19 Dec: alert detail opens the live page (server live-link, fallback to own screen)', () => {
  const src = readFileSync('app/alerts/[id].tsx', 'utf8');
  assert.match(src, /fetchLiveToken\(API_BASE, token, jt\)/);
  assert.match(src, /`\/guardian\/live\/\$\{t\}` : `\/guardian\/\$\{jt\}`/);
  assert.match(src, /live !== '1'/);
  const lib = readFileSync('src/guardianLiveLink.ts', 'utf8');
  assert.match(lib, /\/live-link`/);
});
