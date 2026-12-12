/**
 * 12 Dec 2026 (Callistus): every account should have the profile details
 * from the start. Sign-up asks for name, email, phone and password; Google
 * sign-in gives only name + email. Right after the account is confirmed, a
 * "A few more details" screen (app/complete-profile.tsx) asks for whatever
 * is still missing: phone, date of birth (18+) and gender ("Prefer not to
 * say" counts as an answer). Guests are never asked.
 */

export type ProfileField = 'phone' | 'dob' | 'gender';

export const GENDER_OPTIONS = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'other', label: 'Other' },
  { value: 'prefer_not_to_say', label: 'Prefer not to say' },
] as const;

export type Gender = typeof GENDER_OPTIONS[number]['value'];

type UserLike = { is_guest?: boolean; phone?: string | null; dob?: string | null; gender?: string | null } | null | undefined;

const PHONE_RE = /^\+?[\d\s\-().]{6,20}$/;

export function phoneLooksValid(phone: string): boolean {
  const p = (phone || '').trim();
  return p.replace(/\D/g, '').length >= 6 && PHONE_RE.test(p);
}

export function missingProfileFields(user: UserLike): ProfileField[] {
  if (!user || user.is_guest) return [];
  const out: ProfileField[] = [];
  if (!phoneLooksValid(user.phone || '')) out.push('phone');
  if (!user.dob) out.push('dob');
  if (!user.gender) out.push('gender');
  return out;
}

export function needsProfileCompletion(user: UserLike): boolean {
  return missingProfileFields(user).length > 0;
}

/** DD/MM/YYYY as typed (slashes added automatically). */
export function formatDobInput(raw: string): string {
  const d = (raw || '').replace(/\D/g, '').slice(0, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
}

/** "25/08/1996" -> "1996-08-25", or null when it is not a real date. */
export function dobToIso(typed: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((typed || '').trim());
  if (!m) return null;
  const [, dd, mm, yyyy] = m;
  const day = Number(dd), month = Number(mm), year = Number(yyyy);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) return null;
  if (year < 1900) return null;
  return `${yyyy}-${mm}-${dd}`;
}

export function ageOn(iso: string, today: Date = new Date()): number {
  const [y, m, d] = iso.split('-').map(Number);
  let age = today.getFullYear() - y;
  if (today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d)) age -= 1;
  return age;
}

/** Screens where the profile step must never interrupt. */
export const PROFILE_GUARD_SKIP = new Set([
  'complete-profile', 'consent', 'language', 'how-it-helps', 'login', 'signup', 'verify-email',
  'forgot-password', 'emergency', 'guardian', 'pay-upi', 'admin-upi-review', 'admin-issues',
  'ui-kit', 'state', 'permissions-setup', 'delete-account', 'invite',
]);
