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
  // 30 Dec 2026: the third choice on India's own forms (Census, Aadhaar).
  { value: 'transgender', label: 'Transgender' },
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

/**
 * "25/08/1996" -> "1996-08-25", or null when it is not a real date.
 * 14 Dec 2026: reads the DIGITS only, so a stray or missing slash (phone
 * keyboards can put the cursor on the wrong side of an auto-added "/") or
 * "25-08-1996" / "25.08.1996" still work.
 */
export function dobToIso(typed: string): string | null {
  const digits = (typed || '').replace(/\D/g, '');
  if (digits.length !== 8) return null;
  const dd = digits.slice(0, 2), mm = digits.slice(2, 4), yyyy = digits.slice(4);
  const day = Number(dd), month = Number(mm), year = Number(yyyy);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) return null;
  if (year < 1900) return null;
  return `${yyyy}-${mm}-${dd}`;
}

// 14 Dec 2026 (Callistus): DHARA has under-18 users too (the age step has an
// under-18 path), so don't say DHARA is "only for 18+". Point them to it.
export const UNDER_18_DOB_MSG =
  "The date you entered shows you're under 18. Please check the date and correct it. "
  + "If you are under 18, tap \"I'm under 18\" below.";

/**
 * 14 Dec 2026 (Callistus): say exactly what is wrong with the date of birth,
 * instead of always "enter it as DD/MM/YYYY". null = the date is fine.
 */
export function dobProblem(typed: string, today: Date = new Date()): string | null {
  const digits = (typed || '').replace(/\D/g, '');
  if (!digits) return 'Please enter your date of birth.';
  if (digits.length < 8) return 'Please enter your full date of birth, for example 25/08/1996.';
  const iso = dobToIso(typed);
  if (!iso) return "That date doesn't exist. Please check the day and month.";
  const [y, m, d] = iso.split('-').map(Number);
  if (new Date(y, m - 1, d) > today) return "Date of birth can't be in the future.";
  if (ageOn(iso, today) < 18) return UNDER_18_DOB_MSG;
  return null;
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
  'forgot-password', 'emergency', 'guardian', 'missing-alert', 'pay-upi', 'admin-upi-review', 'admin-issues',
  'ui-kit', 'state', 'permissions-setup', 'delete-account', 'invite', 'under-18', 'children', 'family-ok',
]);
