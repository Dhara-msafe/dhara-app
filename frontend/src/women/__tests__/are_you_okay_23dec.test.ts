/**
 * 23 Dec 2026: she answered "Are you okay?" on the notification
 * and the journey was closed as "arrived". Runs the REAL card code with a
 * pretend phone and presses the buttons by their place on the card.
 *
 * Run: node --experimental-strip-types --import ./src/voice/core/__tests__/ts-resolve.mjs \
 *        --test src/women/__tests__/are_you_okay_23dec.test.ts
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const G = globalThis as any;
G.__phone = { store: new Map<string, string>(), cards: [] as any[], tasks: {} as Record<string, any>, cats: {} as Record<string, any[]>, running: true };

register('data:text/javascript,' + encodeURIComponent(`
const ROOT = ${JSON.stringify(pathToFileURL(root).href)};
const S = {
  'react-native': 'export const Platform = { OS: "android" }; export const AppState = { currentState: "background" };',
  '@react-native-async-storage/async-storage': 'const m = globalThis.__phone.store; export default { async getItem(k) { return m.has(k) ? m.get(k) : null; }, async setItem(k, v) { m.set(k, String(v)); }, async removeItem(k) { m.delete(k); }, async multiRemove(ks) { ks.forEach((k) => m.delete(k)); } };',
  'expo-location': 'const p = globalThis.__phone; export const Accuracy = {}; export async function hasStartedLocationUpdatesAsync() { return p.running; } export async function stopLocationUpdatesAsync() { p.running = false; }',
  'expo-task-manager': 'export function defineTask(name, fn) { globalThis.__phone.tasks[name] = fn; }',
  'expo-router': 'export const router = { push() {} };',
  'expo-notifications': 'const c = globalThis.__phone.cards; export const AndroidImportance = {}; export const AndroidNotificationVisibility = {}; export const SchedulableTriggerInputTypes = {}; export async function setNotificationChannelAsync() {} export async function setNotificationCategoryAsync(id, a) { globalThis.__phone.cats[id] = a; } export async function scheduleNotificationAsync(n) { c.push(n.content); } export async function dismissNotificationAsync() {} export async function cancelScheduledNotificationAsync() {} export async function registerTaskAsync() {} export function addNotificationResponseReceivedListener() {} export async function getLastNotificationResponseAsync() { return null; }',
  '@/src/utils/storage': 'export const storage = { async secureGet() { return "auth"; } };',
  '@/src/auth': 'export const API_BASE = "https://example.test";',
  '@/src/trustedCircle/inviteNotification': 'export async function handleInviteResponse() { return false; } export async function ensureInviteCategory() {}',
  '@/src/familyJourney/ongoing': 'export async function handleOngoingResponse() { return false; }',
};
export async function resolve(sp, ctx, next) {
  if (sp in S) return { url: 'phone:' + encodeURIComponent(sp), shortCircuit: true };
  if (sp.startsWith('@/')) return next(ROOT + '/' + sp.slice(2) + '.ts', ctx);
  return next(sp, ctx);
}
export async function load(url, ctx, next) {
  if (url.startsWith('phone:')) return { format: 'module', source: S[decodeURIComponent(url.slice(6))], shortCircuit: true };
  return next(url, ctx);
}`));

process.env.EXPO_PUBLIC_HEADOUT_BG_TRACKING = 'true';
const bg = await import('../headOutBgTracking');
const alerts = await import('../headOutJourneyAlerts');

const phone = G.__phone;
let online = true;
let reply: any = {};
let calls: { path: string; body: any }[] = [];
let hang: (() => Promise<any>) | null = null;
G.fetch = async (url: string, init: any = {}) => {
  if (hang) return hang();
  if (!online) throw new TypeError('Network request failed');
  calls.push({ path: new URL(url).pathname.split('/').pop()!, body: init.body ? JSON.parse(init.body) : null });
  return { ok: true, status: 200, json: async () => ({ ok: true, ...reply }) };
};
let step = 0;
const fix = () => phone.tasks[bg.BG_TASK]({ data: { locations: [{ coords: { latitude: 17.4 + 0.001 * ++step, longitude: 78.5, accuracy: 8 }, timestamp: Date.now() }] } });
/** Press the button a person would see: by its place on the newest card. */
const card = () => phone.cards.at(-1);
const buttons = () => (phone.cats[card().categoryIdentifier] ?? []).map((b: any) => b.buttonTitle);
const pressOn = (c: any, i: number) => alerts.handleJourneyAlertResponse({
  actionIdentifier: phone.cats[c.categoryIdentifier][i].identifier,
  notification: { request: { identifier: 'headout-live', content: c } },
} as any);
const press = (i: number) => pressOn(card(), i);
const paths = () => calls.map((c) => c.path);
/** Time passes on the card: the tap guard and any held note run out. */
const later = () => {
  phone.store.delete('headout_card_swapped_v1');
  const st = JSON.parse(phone.store.get('headout_live_notif_v1'));
  if (st.holdUntil) st.holdUntil = 1;
  phone.store.set('headout_live_notif_v1', JSON.stringify(st));
};
const HERE = { lat: 17.4, lng: 78.5 };
function trip(destLat: number, extra: any = {}) {
  phone.store.set('headout_alert_target_v1', JSON.stringify({ journeyToken: 'J', destLat, destLng: HERE.lng, radiusM: 200, dueAtMs: Date.now() + 3.6e6 }));
  phone.store.set('headout_live_notif_v1', JSON.stringify({ journeyToken: 'J', startDistM: 9000, lastLat: HERE.lat, lastLng: HERE.lng, lastAt: Date.now(), speedMps: 5, lastTitle: 'On the way', lastBody: '6 km to go', lastPostAt: 0, stage: null, ...extra }));
}
const ask = () => alerts.askNotMoving('J', String(Math.random()));
const far = HERE.lat + 0.06, near = HERE.lat + 0.001;
const session = () => JSON.parse(phone.store.get('ws_head_out_session') ?? 'null');

beforeEach(() => {
  phone.store.clear(); phone.cards.length = 0; phone.running = true;
  online = true; hang = null; calls = []; step = 0; reply = {};
  phone.store.set('headout_bg_tracking_ctx_v1', JSON.stringify({ journeyToken: 'J', autoStopAt: new Date(Date.now() + 3.6e6).toISOString(), startedAt: '' }));
  phone.store.set('ws_head_out_session', JSON.stringify({ journeyToken: 'J' }));
});


test('"Are you okay?" says I\'m okay, and the answer keeps the journey going', async () => {
  trip(far); await ask();
  assert.deepEqual(buttons(), ["I'm okay", 'I need help']);
  assert.match(card().body, /Tap I'm okay/);
  await press(0);
  assert.deepEqual(calls, [{ path: 'deviation', body: { state: 'fine' } }]);
  assert.match(card().title, /journey continues/);
  assert.ok(session(), 'the journey is still on this phone');
  assert.equal(phone.running, true);
});

test('double, triple, many taps on the same spot never end the journey', async () => {
  trip(far); await ask();
  for (let i = 0; i < 6; i++) await press(0);
  assert.ok(!paths().includes('safe'));
  later();
  for (let i = 0; i < 7; i++) await press(0);
  assert.ok(!paths().includes('safe'), 'also after the short guard: it asks, harmless answer first');
  assert.ok(session());
});

test('the card reacts before the server answers; an impatient second tap is harmless', async () => {
  trip(far); await ask();
  let release!: () => void;
  hang = () => new Promise((r) => { release = () => r({ ok: true, status: 200, json: async () => ({}) }); });
  const first = press(0);
  await new Promise((r) => setTimeout(r, 20));
  assert.match(card().title, /journey continues/);
  await press(0);
  release(); hang = null; await first;
  assert.ok(!paths().includes('safe')); assert.ok(session());
});

test('close to check-in time or at the destination, the second tap is not taken either', async () => {
  for (const [dest, stage, first] of [[far, 'soon', "I'm safe"], [near, 'arrived', "I've arrived"], [far, 'missed', "I'm safe"]] as const) {
    trip(dest, { stage }); await ask(); await press(0);
    assert.equal(buttons()[0], first);
    await press(0);
    assert.ok(!paths().includes('safe') && !paths().includes('im-safe'), stage); assert.ok(session());
  }
});

test('"I\'ve arrived" away from the destination asks first; No keeps sharing, Yes ends it', async () => {
  trip(far); await alerts.answeredOkayInApp('J'); await ask(); await press(0); later();
  await press(0);
  assert.deepEqual(buttons(), ['No, keep sharing', '+15 min', 'Yes, end it']);
  assert.ok(!paths().includes('safe'));
  await press(0); assert.ok(session()); later();
  await press(0); await press(2);
  assert.deepEqual(calls.at(-1), { path: 'safe', body: {} }, 'her circle is never told she arrived');
  assert.equal(session(), null);
});

test('"I\'ve arrived" at the destination still ends the journey with one tap', async () => {
  trip(near); await ask(); await press(0); later();
  await press(0);
  assert.deepEqual(calls.at(-1), { path: 'safe', body: { reason: 'arrived', at_destination: true } });
});

test('no signal: a second tap is not kept as "arrived" and does not end it later', async () => {
  trip(far); phone.store.set('headout_pending_answer_v1', JSON.stringify({ journeyToken: 'J', kind: 'help', at: Date.now() }));
  await ask(); online = false;
  const asked = card();
  const first = pressOn(asked, 0);
  await new Promise((r) => setTimeout(r, 20));
  await press(0); await first;
  assert.equal(JSON.parse(phone.store.get('headout_pending_answer_v1')).kind, 'help', 'a waiting help stays');
  assert.ok(!session().pendingSafe);
  online = true; await fix();
  assert.ok(!paths().includes('safe'));
});

test('one tap delivered twice by Android counts once', async () => {
  trip(far, { stage: 'soon' }); await ask(); await press(0); later();
  calls = [];
  const c = card();
  await Promise.all([pressOn(c, 1), pressOn(c, 1)]);
  assert.equal(paths().filter((p) => p === 'extend').length, 1);
});

test('when the question runs out the normal card comes back, with the same guard', async () => {
  trip(far); await ask(); later();
  await fix();
  assert.equal(buttons()[0], "I've arrived");
  await press(0);
  assert.ok(!paths().includes('safe')); assert.equal(buttons()[0], "I've arrived");
});

test('a button on any notification does not also open its page', () => {
  const push = readFileSync(join(root, 'src/push.ts'), 'utf8');
  assert.equal(push.match(/actionIdentifier !== Notifications\.DEFAULT_ACTION_IDENTIFIER/g)?.length, 2);
});

test('"I\'ve arrived": arrived only at the destination, also when she was there and left again', async () => {
  trip(near, { stage: 'arrived' }); await alerts.answeredOkayInApp('J'); await ask(); await press(0); later();
  await press(0);
  assert.deepEqual(calls.at(-1), { path: 'safe', body: { reason: 'arrived', at_destination: true } });
  phone.store.set('ws_head_out_session', JSON.stringify({ journeyToken: 'J' })); calls = [];
  phone.store.set('headout_alert_state_v1', JSON.stringify({ arrivedNotifiedAtMs: Date.now() - 6e5 }));
  trip(far); await ask(); await press(0); later(); await press(0); await press(2);
  assert.deepEqual(calls.at(-1), { path: 'safe', body: {} });
});

test('an old place does not count as being at the destination', async () => {
  trip(near, { lastAt: Date.now() - 20 * 60_000 }); await ask(); await press(0); later();
  await press(0);
  assert.equal(buttons()[2], 'Yes, end it'); assert.ok(!paths().includes('safe'));
});

test('the last card says only what the server confirmed', async () => {
  for (const [r, says] of [[{ told: 2, arrived: true }, /told you arrived/], [{ told: 2, arrived: false }, /told the journey ended/], [{ told: 0 }, /^Location sharing has stopped/], [{}, /^Location sharing has stopped/]] as const) {
    phone.store.set('ws_head_out_session', JSON.stringify({ journeyToken: 'J' }));
    trip(near); await ask(); await press(0); later(); reply = r;
    await press(0);
    assert.match(card().body, says);
  }
});

test('help: "sent" only when someone could be told', async () => {
  const help = async () => { trip(far); await ask(); await press(0); later(); await press(1); await press(0); };
  reply = { told: 0 }; await help();
  assert.match(card().title, /Nobody was told.*112/);
  reply = { told: 1 }; await help();
  assert.match(card().title, /Help alert sent/);
});

test('"your circle is told" is only said when that will happen', async () => {
  trip(far); await ask();
  assert.match(card().body, /trusted circle is told in 5 minutes/);
  const t = JSON.parse(phone.store.get('headout_alert_target_v1'));
  phone.store.set('headout_alert_target_v1', JSON.stringify({ ...t, autoNotify: false }));
  await ask();
  assert.doesNotMatch(card().body, /circle/);
});

// ── 29 Dec 2026 (Callistus): "I'm safe" keeps the journey going ─────────────
const askHelp = async () => { trip(far); await ask(); await press(0); later(); await press(1); await press(0); };

test('after a help alert the card offers I\'m safe; it tells the circle and the journey goes on', async () => {
  reply = { told: 1 }; await askHelp();
  assert.match(card().title, /Help alert sent/);
  assert.deepEqual(buttons(), ["I'm safe", "I've arrived", 'I need help']);
  assert.ok(session().helpSentAt, 'also after the app is reopened');
  await fix(); later(); await fix();
  assert.deepEqual(buttons(), ["I'm safe", "I've arrived", 'I need help'], 'still there on the next location');
  later(); calls = [];
  await press(0);
  assert.deepEqual(paths(), ['im-safe']);
  assert.match(card().title, /Your circle was told you are safe/);
  assert.equal(session().helpSentAt, null);
  assert.equal(phone.running, true, 'live location goes on');
  later(); await fix();
  assert.equal(calls.at(-1)!.path, 'location');
  assert.deepEqual(buttons(), ["I've arrived", 'I need help']);
});

test('I\'m safe after a missed check-in moves the check-in time; only I\'ve arrived ends it', async () => {
  const due = new Date(Date.now() + 15 * 60_000).toISOString();
  trip(far, { stage: 'missed' }); await ask(); await press(0); later();
  reply = { told: 2, expected_checkin_at: due }; calls = [];
  await press(0);
  assert.deepEqual(paths(), ['im-safe']);
  assert.equal(session().serverDeadlineAt, due);
  assert.equal(JSON.parse(phone.store.get('headout_alert_target_v1')).dueAtMs, Date.parse(due));
  assert.ok(session());
});

test('I\'m safe with no signal: says so, keeps sharing location, tells them once back online', async () => {
  trip(far, { stage: 'soon' }); await ask(); await press(0); later();
  online = false; await press(0);
  assert.match(card().title, /waiting to send/);
  assert.equal(session().pendingImSafe, true);
  await fix(); assert.match(card().title, /waiting to send/);
  online = true; reply = { told: 1 }; calls = []; await fix();
  assert.deepEqual(paths(), ['im-safe', 'location']);
  assert.equal(session().pendingImSafe, false);
  await fix(); assert.equal(paths().filter((p) => p === 'im-safe').length, 1);
});

test('help on a journey that had already ended: says NOT sent and points to 112', async () => {
  reply = { told: 0, closed: true }; await askHelp();
  assert.match(card().title, /Help was NOT sent\. Call 112/);
  assert.equal(card().data.openEmergency, true);
  assert.ok(!phone.cards.some((c: any) => /Help alert sent/.test(c.title)));
});

test('each call says which button and when it was tapped', () => {
  const at = new Date(2026, 11, 29, 21, 10, 5).getTime();
  assert.deepEqual(alerts.tapHeader("I'm safe", at), { 'X-Dhara-Action': "I'm safe (tapped 21:10:05)" });
});
