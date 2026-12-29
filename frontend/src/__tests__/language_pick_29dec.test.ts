/** 29 Dec 2026: the newest language pick wins, once, and is not lost when saving fails. */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
const store = new Map<string, string>();
mock.module('@react-native-async-storage/async-storage', { defaultExport: {
  getItem: async (k: string) => store.get(k) ?? null,
  setItem: async (k: string, v: string) => { store.set(k, v); },
  removeItem: async (k: string) => { store.delete(k); },
} });
const L = await import('../languagePick');

test('picked before sign-in: goes to the account signed in to, once', async () => {
  await L.keepPick('te', null);
  assert.equal(await L.pickFor('A'), 'te');
  await L.keepPick('te', 'A');              // being saved to A
  assert.equal(await L.pickFor('B'), null); // never reaches the next account
  await L.pickSaved('te', 'A');
  assert.equal(await L.pickFor('A'), null);
});

test('a newer pick made while the older one is being saved is kept', async () => {
  await L.keepPick('hi', 'A'); await L.pickSaved('te', 'A');
  assert.equal(await L.pickFor('A'), 'hi');
});

test('no signal or a server error: try again; a real refusal: stop', async () => {
  const g = globalThis as any;
  g.fetch = async () => { throw new Error('offline'); };
  assert.equal(await L.sendLanguage('u', 't', 'te'), 'failed');
  for (const [status, want] of [[200, 'saved'], [503, 'failed'], [429, 'failed'], [400, 'refused'], [401, 'refused']] as const) {
    g.fetch = async () => ({ ok: status === 200, status });
    assert.equal(await L.sendLanguage('u', 't', 'te'), want);
  }
});
