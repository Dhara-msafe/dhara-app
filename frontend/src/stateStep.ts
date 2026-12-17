/**
 * "Where do you live?" (Step 4 of 4) for every new account (17 Dec 2026, Callistus).
 *
 * Email sign-up always went to this step after the code; Google sign-in went
 * straight to Home, so a Google account was never asked its state. Now any
 * signed-in account (not a guest) with no state saved is shown the step once
 * on this phone, after the privacy notice and "A few more details".
 */
export const STATE_ASKED_KEY = (uid: string) => `dhara_state_step_asked_v1_${uid}`;

export function needsStateStep(
  user: { id?: string; is_guest?: boolean; state?: string | null } | null | undefined,
  askedOnThisPhone: boolean,
): boolean {
  if (!user?.id || user.is_guest) return false;
  if (user.state) return false;
  return !askedOnThisPhone;
}
