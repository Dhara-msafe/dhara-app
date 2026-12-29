/**
 * 23 Dec 2026: signal drops mid-trip. Runs the REAL pocket service and trip
 * card code with a pretend phone (storage, notifications, network).
 *
 * Run: node --experimental-strip-types --import ./src/voice/core/__tests__/ts-resolve.mjs \
 *        --test src/women/__tests__/reconnect_23dec.test.ts
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { register, createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const G = globalThis as any;
G.__phone = { store: new Map<string, string>(), cards: [] as any[], tasks: {} as Record<string, any>, running: true };

register('data:text/javascript,' + encodeURIComponent(`
const ROOT = ${JSON.stringify(pathToFileURL(root).href)};
const S = {
  'react-native': 'export const Platform = { OS: "android" }; export const AppState = { currentState: "background" };',
  '@react-native-async-storage/async-storage': 'const m = globalThis.__phone.store; export default { async getItem(k) { return m.has(k) ? m.get(k) : null; }, async setItem(k, v) { m.set(k, String(v)); }, async removeItem(k) { m.delete(k); }, async multiRemove(ks) { ks.forEach((k) => m.delete(k)); } };',
  'expo-location': 'const p = globalThis.__phone; export const Accuracy = {}; export async function hasStartedLocationUpdatesAsync() { return p.running; } export async function stopLocationUpdatesAsync() { p.running = false; }',
  'expo-task-manager': 'export function defineTask(name, fn) { globalThis.__phone.tasks[name] = fn; }',
  'expo-router': 'export const router = { push() {} };',
  'expo-notifications': 'const c = globalThis.__phone.cards; export const AndroidImportance = {}; export const AndroidNotificationVisibility = {}; export const SchedulableTriggerInputTypes = {}; export async function setNotificationChannelAsync() {} export async function setNotificationCategoryAsync() {} export async function scheduleNotificationAsync(n) { c.push(n.content.title); } export async function dismissNotificationAsync() {} export async function cancelScheduledNotificationAsync() {} export async function registerTaskAsync() {} export function addNotificationResponseReceivedListener() {} export async function getLastNotificationResponseAsync() { return null; }',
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
const { mergePending, pendingFor } = await import('../pendingAnswer');
const { fetchWithTimeout, valueWithin } = await import('../../utils/fetchTimeout');

const phone = G.__phone;
let online = true;
let calls: { path: string; body: any }[] = [];
let hang: (() => Promise<any>) | null = null;
G.fetch = async (url: string, init: any = {}) => {
  if (hang) return hang();
  if (!online) throw new TypeError('Network request failed');
  calls.push({ path: new URL(url).pathname.split('/').pop()!, body: init.body ? JSON.parse(init.body) : null });
  return { ok: true, status: 200, json: async () => ({ ok: true }) };
};
let step = 0;
const fix = () => phone.tasks[bg.BG_TASK]({ data: { locations: [{ coords: { latitude: 17.4 + 0.001 * ++step, longitude: 78.5, accuracy: 8 }, timestamp: Date.now() }] } });
let n = 0;
const tap = (actionIdentifier: string) => alerts.handleJourneyAlertResponse({
  actionIdentifier, notification: { request: { identifier: 'card', content: { data: { dharaJourney: true, live: true, journeyToken: 'J', n: ++n } } } },
} as any);
const session = () => JSON.parse(phone.store.get('ws_head_out_session') ?? 'null');

beforeEach(() => {
  phone.store.clear(); phone.cards.length = 0; phone.running = true;
  online = true; hang = null; calls = [];
  phone.store.set('headout_bg_tracking_ctx_v1', JSON.stringify({ journeyToken: 'J', autoStopAt: new Date(Date.now() + 3.6e6).toISOString(), startedAt: '' }));
  phone.store.set('ws_head_out_session', JSON.stringify({ journeyToken: 'J' }));
});

test('signal drops and returns: the next location goes out by itself', async () => {
  await fix(); assert.equal(calls.length, 1);
  online = false; await fix(); await fix(); assert.equal(calls.length, 1);
  online = true; await fix();
  assert.deepEqual(calls.map((c) => c.path), ['location', 'location']);
  assert.ok(calls[1].body.age_seconds <= 1, 'a fresh place, not an old one');
});

test('a location still being sent does not pile up behind it', async () => {
  let release!: () => void; let asked = 0;
  hang = () => { asked++; return new Promise((r) => { release = () => r({ ok: true, status: 200, json: async () => ({}) }); }); };
  const first = fix();
  await new Promise((r) => setTimeout(r, 20));
  await fix(); await fix();
  assert.equal(asked, 1);
  release(); await first;
  hang = null; await fix();
  assert.equal(calls.length, 1, 'the next one goes as soon as the first is done');
});

const atDestination = () => {
  phone.store.set('headout_alert_target_v1', JSON.stringify({ journeyToken: 'J', destLat: 17.4, destLng: 78.5, radiusM: 200 }));
  phone.store.set('headout_live_notif_v1', JSON.stringify({ journeyToken: 'J', startDistM: 9000, lastLat: 17.4, lastLng: 78.5, lastAt: Date.now(), speedMps: 0, lastBody: '', lastPostAt: 0 }));
};

test('"I\'ve arrived" with no signal: kept, no location sent meanwhile, circle told on reconnect', async () => {
  atDestination();
  online = false; await tap('arrived');
  assert.match(phone.cards.at(-1), /Waiting for signal/);
  assert.equal(session().pendingSafe, true);
  assert.equal(session().pendingReason, 'arrived');
  await fix(); assert.equal(calls.length, 0);
  assert.equal(phone.running, true, 'the service stays on to deliver it');
  online = true; await fix();
  assert.deepEqual(calls, [{ path: 'safe', body: { reason: 'arrived', at_destination: true } }]);
  assert.equal(phone.running, false);
  assert.equal(session(), null);
  assert.match(phone.cards.at(-1), /Journey ended ✓/);
  await fix(); assert.equal(calls.length, 1, 'nothing more is sent after the journey ends');
});

test('"Yes, send help" with no signal: says NOT sent, then sends it once by itself', async () => {
  online = false; await tap('help_yes');
  assert.match(phone.cards.at(-1), /help NOT sent yet\. Call 112/);
  await fix();
  online = true; await fix(); await fix();
  assert.equal(calls.filter((c) => c.path === 'help').length, 1);
  assert.ok(calls.some((c) => c.path === 'location'), 'location keeps going with help');
  assert.match(phone.cards.join('|'), /Help alert sent/);
});

test('"I\'m safe" after an unsent help replaces it: no late help alert', async () => {
  online = false; await tap('help_yes');
  phone.store.delete('headout_card_swapped_v1');   // a few seconds later, not a double tap
  await tap('checkin_safe');
  online = true; await fix();
  assert.deepEqual(calls.map((c) => c.path), ['im-safe', 'location'], 'the journey goes on');
});

test('waiting-answer rules', () => {
  const p = (kind: any, at = 0) => ({ journeyToken: 'J', kind, at });
  assert.equal(mergePending(p('help'), p('fine')).kind, 'help');
  assert.equal(mergePending(p('safe'), p('help')).kind, 'help');
  assert.equal(mergePending(p('safe'), p('im_safe')).kind, 'safe');
  assert.equal(mergePending(p('help'), p('im_safe')).kind, 'im_safe');
  assert.equal(mergePending(p('im_safe'), p('fine')).kind, 'im_safe');
  assert.equal(pendingFor(p('safe'), 'OTHER', 0), null);
  assert.equal(pendingFor(p('fine'), 'J', 11 * 60_000), null);
  assert.equal(pendingFor(p('help'), 'J', 60 * 60_000)?.kind, 'help');
});

test('a request with no answer gives up; a slow area name does not hold the position', async () => {
  hang = () => new Promise(() => {});
  await assert.rejects(fetchWithTimeout('https://example.test/x', {}, 20), /timeout/);
  assert.equal(await valueWithin(new Promise<string>(() => {}), 20, null), null);
});

test('the APK build carries the native part: network client, direct delivery, built from source', () => {
  const read = (p: string) => readFileSync(join(root, p), 'utf8');
  const require = createRequire(join(root, 'package.json'));
  const { addReconnectingHttp } = require('./plugins/withReconnectingHttp.js');
  const out = addReconnectingHttp('class A {\n  override fun onCreate() {\n    super.onCreate()\n    loadReactNative(this)\n  }\n}');
  assert.match(out, /super\.onCreate\(\)[\s\S]*pingInterval\(10[\s\S]*loadReactNative/);
  assert.equal(addReconnectingHttp(out), out);
  assert.throws(() => addReconnectingHttp('class A {}'));
  assert.ok(JSON.parse(read('app.json')).expo.plugins.includes('./plugins/withReconnectingHttp'));
  const pkg = JSON.parse(read('package.json'));
  assert.deepEqual(pkg.expo.autolinking.android.buildFromSource, ['expo-location', 'expo-task-manager']);
  assert.match(pkg.scripts.postinstall, /patch-package/);
  // The patches are for exactly the versions installed (else the build stops).
  for (const lib of ['expo-location', 'expo-task-manager']) {
    const v = JSON.parse(read(`node_modules/${lib}/package.json`)).version;
    assert.ok(existsSync(join(root, 'patches', `${lib}+${v}.patch`)), lib);
  }
});
