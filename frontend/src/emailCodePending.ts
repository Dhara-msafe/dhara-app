/**
 * 12 Dec 2026 (Callistus): a new email + password account confirms its email
 * with a 6-digit code before it is signed in.
 *
 * The server answers /api/auth/firebase with 403 {code: "email_code_required"}
 * for such an account. We keep Firebase's proof (ID token, valid ~1 hour) in
 * memory only, never on disk or in the URL, so the "Enter the code" screen can
 * check the code and ask for a new one. If the app is closed in between, the
 * person simply signs in again and gets a fresh code.
 */

export const EMAIL_CODE_REQUIRED = 'email_code_required';

export type PendingEmailCode = {
  idToken: string;
  emailHint: string;
  sent: boolean;
  resendAfterSeconds: number;
  /** Signing in again (30 Dec 2026), not finishing a new account. */
  login?: boolean;
  /** Runs once with the new session, e.g. to move an old account to Firebase. */
  onSession?: (token: string) => Promise<void>;
  at: number;
};

let pending: PendingEmailCode | null = null;
const PENDING_MAX_AGE_MS = 55 * 60 * 1000; // Firebase ID tokens last 1 hour

export function setPendingEmailCode(p: Omit<PendingEmailCode, 'at'>): void {
  pending = { ...p, at: Date.now() };
}

export function getPendingEmailCode(now: number = Date.now()): PendingEmailCode | null {
  if (pending && now - pending.at > PENDING_MAX_AGE_MS) pending = null;
  return pending;
}

export function clearPendingEmailCode(): void {
  pending = null;
}

/** Reads the server's 403 body. Returns the detail when it asks for a code. */
export function codeRequiredDetail(body: any): { message: string; email_hint: string; sent: boolean; resend_after_seconds: number; login: boolean; ticket?: string } | null {
  const d = body?.detail;
  if (!d || typeof d !== 'object' || d.code !== EMAIL_CODE_REQUIRED) return null;
  return {
    message: typeof d.message === 'string' ? d.message : 'Enter the 6-digit code we emailed you.',
    email_hint: typeof d.email_hint === 'string' ? d.email_hint : 'your email',
    sent: d.sent !== false,
    resend_after_seconds: Number(d.resend_after_seconds) > 0 ? Number(d.resend_after_seconds) : 30,
    login: d.login === true,
    ticket: typeof d.ticket === 'string' ? d.ticket : undefined,
  };
}

/** Error thrown by login/register when the code screen should open. */
export function codeRequiredError(message: string): Error & { code: string } {
  const err: any = new Error(message);
  err.code = EMAIL_CODE_REQUIRED;
  return err;
}

/** Keep only digits, at most 6 (handles pasted "123 456" or "Code: 123456"). */
export function cleanCode(raw: string): string {
  return (raw || '').replace(/\D/g, '').slice(0, 6);
}
