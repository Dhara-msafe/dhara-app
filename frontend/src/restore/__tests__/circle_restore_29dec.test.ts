/** 29 Dec 2026: the Trusted circle comes back after sign-in and a failure never empties it. */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
let uid: string | null = 'A';
const saved: Record<string, any[]> = {};
let answer: () => Promise<any[]> = async () => [];
let asked = 0;
// auth.tsx is a screen file node cannot load: this stands in for it.
(globalThis as any).__uid = () => uid;
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, next) {
  return s.endsWith('/auth') ? { url: 'data:text/javascript,export const getActiveUserIdSync = () => globalThis.__uid();', shortCircuit: true } : next(s, c);
}`));
mock.module('../../women/api', { namedExports: { getCircle: async () => saved[uid!] ?? [], saveCircle: async (l: any[]) => { saved[uid!] = l; } } });
mock.module('../../trustedCircle/api', { namedExports: { listInvitations: async () => { asked += 1; return answer(); } } });
const { refreshCircle, circleStatus } = await import('../../trustedCircle/circleStore');
const { keepTrying } = await import('../keepTrying');
const amma = { id: 'l1', contact_name: 'Amma', contact_phone: '9876543210', status: 'accepted' };

test('a failed request keeps the saved people and says it is retrying', async () => {
  saved.A = [{ id: 'link:l1', linkId: 'l1', name: 'Amma', phone: '9876543210' }];
  answer = async () => { throw new Error('offline'); };
  assert.equal(circleStatus(), 'loading');
  await assert.rejects(refreshCircle('t'));
  assert.equal(saved.A.length, 1); assert.equal(circleStatus(), 'retrying');
});
test('new install: tried again until it is there, without opening any page', async () => {
  saved.A = []; mock.timers.enable({ apis: ['setTimeout'] });
  const job = keepTrying(() => refreshCircle('t'));
  const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  await settle(); assert.equal(circleStatus(), 'retrying');
  answer = async () => [amma];
  mock.timers.tick(2000); await settle();
  assert.equal(saved.A[0].name, 'Amma'); assert.equal(circleStatus(), 'ok'); assert.ok(job.done());
  job.stop(); mock.timers.reset();
});
test('another account signs in meanwhile: it does not get these people', async () => {
  let go: (v: any[]) => void = () => {};
  answer = () => new Promise((r) => { go = r; });
  const p = refreshCircle('t'); uid = 'B'; go([amma]); await p;
  assert.equal(saved.B, undefined); assert.equal(circleStatus(), 'loading'); uid = 'A';
});
test('asked while an older request is on its way: asks once more after it', async () => {
  asked = 0; answer = async () => [];
  const a = refreshCircle('t'); answer = async () => [amma];
  const [b, c] = await Promise.all([refreshCircle('t'), refreshCircle('t')]); await a;
  assert.equal(asked, 2); assert.equal(b.length, 1); assert.equal(c.length, 1);
});
