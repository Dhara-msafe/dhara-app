// 12 Dec 2026 (Callistus): new accounts enter a 6-digit email code before
// they are signed in. Wiring checks + the pure helpers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  codeRequiredDetail, cleanCode, setPendingEmailCode, getPendingEmailCode,
  clearPendingEmailCode, EMAIL_CODE_REQUIRED,
} from '../emailCodePending.ts';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const auth = read('../auth.tsx');
const signup = read('../../app/signup.tsx');
const login = read('../../app/login.tsx');
const screen = read('../../app/verify-email.tsx');

test('server 403 email_code_required is recognised, other 403s are not', () => {
  const d = codeRequiredDetail({ detail: { code: 'email_code_required', email_hint: 'n•••@x.com', sent: true, resend_after_seconds: 30, message: 'm' } });
  assert.equal(d.email_hint, 'n•••@x.com');
  assert.equal(codeRequiredDetail({ detail: 'Please verify your email address first.' }), null);
  assert.equal(codeRequiredDetail(null), null);
});

test('code input keeps only 6 digits (paste friendly)', () => {
  assert.equal(cleanCode('Code: 123 456'), '123456');
  assert.equal(cleanCode('12345678'), '123456');
});

test('Firebase proof is kept in memory only and expires before the token does', () => {
  setPendingEmailCode({ idToken: 't', emailHint: 'h', sent: true, resendAfterSeconds: 30 });
  assert.ok(getPendingEmailCode());
  assert.equal(getPendingEmailCode(Date.now() + 56 * 60 * 1000), null);
  clearPendingEmailCode();
  assert.doesNotMatch(read('../emailCodePending.ts'), /AsyncStorage|SecureStore|localStorage/);
});

test('register and login check for the code before the old link message', () => {
  const n = (auth.match(/await _throwIfCodeRequired\(r, fb\.idToken\);/g) || []).length;
  assert.equal(n, 2);
  assert.match(auth, /\/api\/auth\/email-code\/verify/);
  assert.match(auth, /\/api\/auth\/email-code\/resend/);
});

test('signup and login open the code screen', () => {
  assert.match(signup, /e\?\.code === EMAIL_CODE_REQUIRED[\s\S]{0,80}\/verify-email/);
  assert.match(login, /e\?\.code === EMAIL_CODE_REQUIRED[\s\S]{0,80}\/verify-email/);
  assert.equal(EMAIL_CODE_REQUIRED, 'email_code_required');
});

test('code screen: one-time-code autofill, resend timer, change email', () => {
  assert.match(screen, /textContentType="oneTimeCode"/);
  assert.match(screen, /Resend code in 0:/);
  assert.match(screen, /Use a different email/);
});

// 30 Dec 2026 (Callistus): signing in again with a password asks for a code too.
test('sign-in code: login mode, ticket for the original password route, and the right next screen', () => {
  const d = codeRequiredDetail({ detail: { code: 'email_code_required', login: true, ticket: 'tk' } });
  assert.equal(d.login, true);
  assert.equal(d.ticket, 'tk');
  assert.equal(codeRequiredDetail({ detail: { code: 'email_code_required' } }).login, false);
  assert.match(auth, /code_step: true/);
  assert.match(auth, /isNew: data\.is_new !== false/);
  assert.match(screen, /if \(login\) \{ router\.replace\(after as any\); return; \}/);
  assert.match(screen, /login \? 'Sign in' : 'Verify email'/);
});
