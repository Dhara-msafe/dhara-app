/**
 * The account copy (29 Dec 2026): sign in again, find DHARA as it was left.
 *
 * Phone first: every screen keeps reading and writing the phone. This compares
 * the phone with the locked copy on the server (after sign-in, when the app
 * comes back, and a few seconds after something is saved) and carries over
 * whichever changed (src/restore/merge.ts). Private items (safety plan,
 * phrases, notices, missing person answers, fraud checklist) only after a yes.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE } from '../apiBase';
import { getActiveUserIdSync } from '../auth';
import { fetchWithTimeout } from '../utils/fetchTimeout';
import { COPY_ITEMS } from './items';
import { noteRestored } from './changed';
import { decide, mark } from './merge';

const URL = `${API_BASE}/api/account-copy`;
const MARKS = (uid: string) => `account_copy_marks_v1_${uid}`;
const CHOICE = (uid: string) => `account_copy_choice_v1_${uid}`;
const WAIT_MS = 20_000;

export type Choice = 'yes' | 'no' | 'not_asked';
/** `ready` false: not known yet, or the server cannot keep copies right now. */
export type CopyState = { uid: string | null; ready: boolean; choice: Choice };
let state: CopyState = { uid: null, ready: false, choice: 'not_asked' };
const watchers = new Set<() => void>();
export const copyState = () => state;
export const watchCopyState = (fn: () => void) => { watchers.add(fn); return () => { watchers.delete(fn); }; };
function setState(next: CopyState) { state = next; watchers.forEach((fn) => fn()); }

const parse = (raw: string | null): Record<string, string> => { try { return JSON.parse(raw || '{}') ?? {}; } catch { return {}; } };
const toChoice = (ok: unknown): Choice => (ok === true ? 'yes' : ok === false ? 'no' : 'not_asked');

/** What the person chose, from this phone, so screens are right without a network. */
export async function loadCopyChoice(uid: string | null): Promise<void> {
  if (!uid) { setState({ uid: null, ready: false, choice: 'not_asked' }); return; }
  if (state.uid === uid) return;
  setState({ uid, ready: false, choice: 'not_asked' });
  const saved = await AsyncStorage.getItem(CHOICE(uid)).catch(() => null);
  if (state.uid === uid && !state.ready && (saved === 'yes' || saved === 'no')) setState({ uid, ready: true, choice: saved });
}

async function call(token: string, init: RequestInit & { path?: string }): Promise<any> {
  const r = await fetchWithTimeout(URL + (init.path ?? ''), {
    ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  }, WAIT_MS);
  if (!r.ok) throw Object.assign(new Error(`account copy ${r.status}`), { status: r.status });
  return r.json();
}

let line: Promise<unknown> = Promise.resolve();
/** One at a time: two at once could each undo what the other just did. */
function next<T>(job: () => Promise<T>): Promise<T> {
  const run = line.then(job, job);
  line = run.catch(() => {});
  return run;
}

/** Throws when the network or the server fails, so the caller tries again. */
export const syncAccountCopy = (token: string, uid: string) => next(() => doSync(token, uid));

async function doSync(token: string, uid: string): Promise<void> {
  if (getActiveUserIdSync() !== uid) return;
  let got: any;
  try { got = await call(token, { method: 'GET' }); }
  catch (e: any) {
    // Not switched on, or an older server: nothing to bring back, nothing to retry.
    if ([401, 403, 404, 503].includes(e?.status)) return;
    throw e;
  }
  if (getActiveUserIdSync() !== uid) return;
  const choice = toChoice(got.private_ok);
  setState({ uid, ready: true, choice });
  await AsyncStorage.setItem(CHOICE(uid), choice).catch(() => {});

  const marks = parse(await AsyncStorage.getItem(MARKS(uid)));
  const push: Record<string, string | null> = {};
  const agreed: Record<string, string | null> = {};
  let restored = false;
  for (const item of COPY_ITEMS) {
    if (item.private && choice !== 'yes') { delete marks[item.name]; continue; }
    try {
      const local = await item.read(uid);
      const there = got.items?.[item.name];   // value null: removed on another phone
      const step = decide(local, there?.value ?? null, marks[item.name], item.how, !!there && there.value === null);
      if (step.write) {
        if (getActiveUserIdSync() !== uid) return;   // signed out meanwhile
        if ((await item.read(uid)) !== local) continue;   // just changed here: next time
        if (step.value === null) await item.remove(uid); else await item.write(uid, step.value);
        restored = true;
      }
      if (step.push) { push[item.name] = step.value; agreed[item.name] = step.value; }
      else if (step.value !== null) marks[item.name] = mark(step.value);
      else delete marks[item.name];
    } catch { /* this one could not be read or written: leave both sides as they are */ }
  }
  await AsyncStorage.setItem(MARKS(uid), JSON.stringify(marks));
  if (restored) noteRestored();
  if (!Object.keys(push).length) return;
  await call(token, { method: 'PUT', body: JSON.stringify({ items: push }) });
  for (const [name, value] of Object.entries(agreed)) {
    if (value === null) delete marks[name]; else marks[name] = mark(value);
  }
  await AsyncStorage.setItem(MARKS(uid), JSON.stringify(marks));
}

/** Her yes or no. Throws when it could not be saved: nothing changes then. */
export const chooseCopy = (token: string, uid: string, on: boolean, language: string) => next(async () => {
  await call(token, { method: 'POST', path: '/choice', body: JSON.stringify({ on, language }) });
  const choice: Choice = on ? 'yes' : 'no';
  await AsyncStorage.setItem(CHOICE(uid), choice).catch(() => {});
  if (state.uid === uid) setState({ uid, ready: true, choice });
});
