/**
 * 23 Dec 2026: a family trip has no location to check, so "I've arrived" on
 * its notification asks once more before the family is told.
 *
 * Run: node --experimental-strip-types --import ./src/voice/core/__tests__/ts-resolve.mjs \
 *        --test src/women/__tests__/family_arrived_23dec.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const G = globalThis as any;
G.__fj = { store: new Map<string, string>(), cards: [] as any[], cats: {} as Record<string, any[]> };
register('data:text/javascript,' + encodeURIComponent(`
const S = {
  'react-native': 'export const Platform = { OS: "android" };',
  '@react-native-async-storage/async-storage': 'const m = globalThis.__fj.store; export default { async getItem(k) { return m.has(k) ? m.get(k) : null; }, async setItem(k, v) { m.set(k, String(v)); }, async removeItem(k) { m.delete(k); } };',
  'expo-router': 'export const router = { push() {} };',
  'expo-notifications': 'export const DEFAULT_ACTION_IDENTIFIER = "default"; export const AndroidImportance = {}; export const AndroidNotificationVisibility = {}; export async function setNotificationChannelAsync() {} export async function setNotificationCategoryAsync(id, a) { globalThis.__fj.cats[id] = a; } export async function scheduleNotificationAsync(n) { globalThis.__fj.cards.push(n.content); } export async function dismissNotificationAsync() {}',
  '@/src/utils/storage': 'export const storage = { async secureGet() { return "auth"; } };',
  '@/src/apiBase': 'export const API_BASE = "https://example.test";',
};
export async function resolve(sp, ctx, next) {
  return sp in S ? { url: 'phone:' + encodeURIComponent(sp), shortCircuit: true } : next(sp, ctx);
}
export async function load(url, ctx, next) {
  return url.startsWith('phone:') ? { format: 'module', source: S[decodeURIComponent(url.slice(6))], shortCircuit: true } : next(url, ctx);
}`));
const fj = await import('../../familyJourney/ongoing');

let calls: any[] = [];
let told = 1;
G.fetch = async (url: string, init: any) => { calls.push([url.split('/').pop(), JSON.parse(init.body)]); return { ok: true, status: 200, json: async () => ({ ok: true, told }) }; };
const card = () => G.__fj.cards.at(-1);
const press = (i: number) => fj.handleOngoingResponse({
  actionIdentifier: G.__fj.cats[card().categoryIdentifier][i].identifier,
  notification: { request: { identifier: 'x', content: card() } },
} as any);
const start = () => { calls = []; return fj.showOngoing({ uid: 'u', serverToken: 'T', deadline: null, checkinMins: 60, arrivalNames: ['Amma'], missedNames: [] } as any); };

test('"I\'ve arrived" asks first; Not yet keeps the trip; Yes tells the family', async () => {
  await start(); await press(1);
  assert.equal(card().title, 'Have you arrived?'); assert.deepEqual(calls, []);
  await press(0);
  assert.equal(card().title, 'Family Journey running'); assert.deepEqual(calls, []);
  await press(1); await press(1);
  assert.deepEqual(calls, [['safe', { reason: 'arrived' }]]);
  assert.match(card().body, /Amma has been told/);
});

test('says so when nobody could be told', async () => {
  told = 0; await start(); await press(1); await press(1);
  assert.match(card().body, /could not be told/);
});
