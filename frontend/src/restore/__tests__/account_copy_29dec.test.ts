/** 29 Dec 2026: the account copy between a phone and the server, both acted out here. */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

type Phone = { store: Map<string, string>; secure: Map<string, string>; broken: boolean };
const newPhone = (): Phone => ({ store: new Map(), secure: new Map(), broken: false });
let phone = newPhone();
let uid: string | null = 'A';
const server = { items: new Map<string, string | null>(), ok: null as boolean | null, down: false, calls: [] as string[] };

mock.module('@react-native-async-storage/async-storage', { defaultExport: {
  getItem: async (k: string) => phone.store.get(k) ?? null,
  setItem: async (k: string, v: string) => { phone.store.set(k, v); },
  removeItem: async (k: string) => { phone.store.delete(k); },
  multiGet: async (ks: string[]) => ks.map((k) => [k, phone.store.get(k) ?? null]),
  multiSet: async (rows: [string, string][]) => { rows.forEach(([k, v]) => phone.store.set(k, v)); },
} });
mock.module('react-native', { namedExports: { Platform: { OS: 'android' } } });
mock.module('../../apiBase', { namedExports: { API_BASE: '' } });
// auth.tsx is a screen file node cannot load: this stands in for it.
(globalThis as any).__uid = () => uid;
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, next) {
  return s.endsWith('/auth') ? { url: 'data:text/javascript,export const getActiveUserIdSync = () => globalThis.__uid();', shortCircuit: true } : next(s, c);
}`));
mock.module('../../guide/guideRegistry', { namedExports: { GUIDE_COPY_KEYS: ['g.off', 'g.home', 'g.ask'] } });
mock.module('../../draftHistory', { namedExports: {
  readHistoryForCopy: async () => phone.store.get('notices') ?? null,
  writeHistoryFromCopy: async (_u: string, v: string) => { phone.store.set('notices', v); },
} });
mock.module('../../women/codePhraseStore', { namedExports: {
  readPhraseForCopy: async (w: string) => { if (phone.broken) throw new Error('locked'); return phone.secure.get(w) ?? null; },
  writePhraseFromCopy: async (w: string, _u: string, v: string) => { if (v) phone.secure.set(w, v); else phone.secure.delete(w); },
} });
mock.module('../../utils/fetchTimeout', { namedExports: { fetchWithTimeout: async (url: string, init: any) => {
  if (server.down) throw new Error('offline');
  const reply = (body: any, status = 200) => ({ ok: status < 300, status, json: async () => body });
  server.calls.push(`${init.method} ${url}`);
  if (url.endsWith('/choice')) {
    server.ok = JSON.parse(init.body).on;
    if (!server.ok) for (const k of PRIVATE) server.items.delete(k);
    return reply({});
  }
  if (init.method === 'GET') return reply({ private_ok: server.ok, items: Object.fromEntries([...server.items].map(([k, value]) => [k, { value }])) });
  const { items } = JSON.parse(init.body);
  if (Object.keys(items).some((k) => PRIVATE.includes(k)) && server.ok !== true) return reply({}, 403);
  for (const [k, v] of Object.entries(items)) server.items.set(k, v as any);
  return reply({ ok: true });
} } });
const { syncAccountCopy, chooseCopy, copyState, loadCopyChoice } = await import('../accountCopy');
const { COPY_ITEMS } = await import('../items');
const { onRestored } = await import('../changed');
const PRIVATE = COPY_ITEMS.filter((i) => i.private).map((i) => i.name);
const sync = () => syncAccountCopy('t', 'A');
const fresh = () => { server.items.clear(); server.ok = null; server.down = false; server.calls = []; phone = newPhone(); uid = 'A'; };

test('the app and the server name the same items', async () => {
  const { readFileSync } = await import('node:fs');
  const py = readFileSync('../backend/api/account_copy_router.py', 'utf8');
  const names = (which: string) => [...py.match(new RegExp(`^${which} = frozenset\\(\\{([\\s\\S]*?)\\}\\)`, 'm'))![1].matchAll(/"(\w+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(COPY_ITEMS.filter((i) => !i.private).map((i) => i.name).sort(), names('SETTINGS'));
  assert.deepEqual([...PRIVATE].sort(), names('PRIVATE'));
});

test('uninstall, install, sign in: settings and private items are back, screens are told', async () => {
  fresh();
  phone.store.set('dhara_user_interests_v1_A', '["cyber"]');
  phone.store.set('ws_safety_plan_A', '{"0":"my aunt"}');
  phone.store.set('g.home', '1');
  phone.secure.set('code_phrase', 'did you water the plants');
  await sync();
  assert.deepEqual([...server.items.keys()].sort(), ['guide', 'interests'], 'nothing private without a yes');
  assert.equal(copyState().choice, 'not_asked');
  await chooseCopy('t', 'A', true, 'te'); await sync();
  assert.equal(server.items.get('code_phrase'), 'did you water the plants');

  phone = newPhone();
  let told = 0; const off = onRestored(() => { told += 1; });
  await sync(); off();
  assert.equal(phone.store.get('ws_safety_plan_A'), '{"0":"my aunt"}');
  assert.equal(phone.store.get('dhara_user_interests_v1_A'), '["cyber"]');
  assert.equal(phone.store.get('g.home'), '1');
  assert.equal(phone.secure.get('code_phrase'), 'did you water the plants');
  assert.equal(told, 1);
  server.calls = []; await sync();
  assert.deepEqual(server.calls, ['GET /api/account-copy'], 'nothing left to send');
});

test('no network at sign-in, a notice written meanwhile: both the old and the new are kept', async () => {
  fresh(); server.ok = true;
  phone.store.set('notices', '[{"id":"old"}]'); await sync();
  phone = newPhone(); server.down = true;
  await assert.rejects(sync(), 'the caller tries again');
  phone.store.set('notices', '[{"id":"new"}]');
  server.down = false; await sync();
  assert.deepEqual(JSON.parse(phone.store.get('notices')!).map((n: any) => n.id), ['new', 'old']);
  assert.equal(server.items.get('notices'), phone.store.get('notices'));
});

test('a phrase cleared on one phone goes from the other one too, and does not come back', async () => {
  fresh(); server.ok = true;
  const one = phone; one.secure.set('code_phrase', 'x y z'); await sync();
  const two = phone = newPhone(); await sync();
  assert.equal(two.secure.get('code_phrase'), 'x y z');
  phone = one; one.secure.delete('code_phrase'); await sync();
  assert.equal(server.items.get('code_phrase'), null);
  phone = two; await sync(); assert.equal(two.secure.has('code_phrase'), false);
  phone = one; await sync(); assert.equal(one.secure.has('code_phrase'), false);
});

test('a phone store that cannot be read, or a copy that is missing, never deletes anything', async () => {
  fresh(); server.ok = true;
  phone.secure.set('code_phrase', 'x y z'); await sync();
  phone.broken = true; await sync();
  assert.equal(server.items.get('code_phrase'), 'x y z');
  phone.broken = false; server.items.delete('code_phrase'); await sync();
  assert.equal(phone.secure.get('code_phrase'), 'x y z');
});

test('the newest change wins between two phones', async () => {
  fresh();
  const one = phone; one.store.set('ws_checkin_enabled_A', '1'); await sync();
  const two = phone = newPhone(); await sync();
  two.store.set('ws_checkin_enabled_A', '0'); await sync();
  phone = one; await sync();
  assert.equal(one.store.get('ws_checkin_enabled_A'), '0');
});

test('no: the server copy goes, the phone keeps its own; the answer is known offline', async () => {
  fresh(); server.ok = true;
  phone.store.set('ws_safety_plan_A', '{"0":"x"}'); await sync();
  await chooseCopy('t', 'A', false, 'en'); await sync();
  assert.equal(server.items.has('safety_plan'), false);
  assert.equal(phone.store.get('ws_safety_plan_A'), '{"0":"x"}');
  await loadCopyChoice(null); await loadCopyChoice('A');
  assert.equal(copyState().choice, 'no');
});

test('signed out, or another account, while the answer was on its way: nothing is written', async () => {
  fresh(); server.items.set('interests', '["cyber"]');
  const p = sync(); uid = 'B'; await p;
  assert.equal(phone.store.size, 0);
});
