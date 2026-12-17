/**
 * Home is the last stop for Back (17 Dec 2026, Callistus).
 *
 * Sign in, Create account, the email code, the privacy notice, "A few more
 * details" and "Where do you live?" all lead to Home. Some of them were left
 * underneath it in the history, so pressing Back on Home went back to the
 * Sign in screen. Once the main app (the "(tabs)" group) is showing, nothing
 * may stay below it: Back retraces the screens opened from Home and stops at
 * Home.
 */
export const TABS_ROUTE = '(tabs)';

/** Index of the main-app route in the root history, or -1 when absent. */
export function tabsIndex(routes: { name: string }[]): number {
  return routes.findIndex((r) => r.name === TABS_ROUTE);
}

/** True when there is anything below the main app that Back could reach. */
export function hasScreensBelowHome(routes: { name: string }[]): boolean {
  return tabsIndex(routes) > 0;
}
