/** Pure rule for when the Women's Shield PIN is asked (17 Dec 2026, Callistus). */

/**
 * On a Shield screen, ask when Discreet mode is on (to come back out of it,
 * once) or when this account may not have a PIN yet (to set it the first
 * time). Otherwise never: no PIN on every Shield screen, no 5-minute timer.
 */
export function shieldNeedsPin(opts: { onShieldScreen: boolean; discreetOn: boolean; pinKnown: boolean }): boolean {
  if (!opts.onShieldScreen) return false;
  return opts.discreetOn || !opts.pinKnown;
}
