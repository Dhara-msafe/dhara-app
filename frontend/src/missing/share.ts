/**
 * Asking the trusted circle to help look for someone.
 *
 * Only what is listed in `shareDetails` (message.ts) leaves the device, and only
 * when the person taps Send.
 */
import { API_BASE } from '../apiBase';
import { loadWords } from '../lang/lists';
import { translate } from '../lang/translate';
import { shareDetails, type PosterFields, type ShareDetails } from './message';
import { ageInYears, type Answers } from './model';
import { langOf, sayer, type Say } from './words';

export * from './message';
export type ToldPerson = { link_id: string; told_at: string | null; poster: boolean; app: boolean; email: boolean; found_told: boolean };
export type ShareState = { status: 'none' | 'open' | 'closed'; people: ToldPerson[]; missed?: string[] };
/** What one trusted person sees. */
export type SharedAlert =
  | { open: false; found: boolean; name: string; poster: boolean }
  | ({ open: true; owner_name: string; has_photo: boolean; since: string; poster: PosterFields | null } & ShareDetails);

/** Every line in any app language. The list of that language must be loaded. */
export function sayIn(code: string, name: string): Say {
  const say = sayer(langOf(code), name);
  return (line, vars) => translate(say(line, vars), code);
}
export const readyToSay = (code: string) => Promise.resolve(loadWords(code));

async function ask<T>(path: string, token: string | null, body?: unknown): Promise<T> {
  const r = await fetch(`${API_BASE}/api/missing/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.ok) {
    const detail = (await r.json().catch(() => ({})))?.detail;
    throw Object.assign(new Error(typeof detail === 'string' ? detail : 'It could not be sent. Check your internet and try again.'), { status: r.status });
  }
  return r.json();
}

export const readShare = (token: string, draftId: string) => ask<ShareState>(`share/${draftId}`, token);
export const closeShare = (token: string, draftId: string, tell: boolean) => ask<ShareState>(`share/${draftId}/found`, token, { tell });
export function sendToCircle(token: string, a: Answers, say: Say, to: {
  draftId: string; linkIds: string[]; showPhoto: boolean; poster?: PosterFields;
}): Promise<ShareState> {
  return ask<ShareState>('share', token, {
    draft_id: to.draftId, link_ids: to.linkIds, ...shareDetails(a, say), age_years: ageInYears(a.age),
    show_photo: to.showPhoto, poster: to.poster ?? null,
  });
}

export const readShared = (key: string) => ask<SharedAlert>(`shared/${encodeURIComponent(key)}`, null);
export const sharedPhotoUrl = (key: string) => `${API_BASE}/api/missing/shared/${encodeURIComponent(key)}/photo`;
