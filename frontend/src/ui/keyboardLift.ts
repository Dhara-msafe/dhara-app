/**
 * How far a bottom-pinned area must move up so nothing hides behind the
 * keyboard (phone test, 23 Dec 2026: the Ask typing bar sat half under a
 * Samsung keyboard on a 3-button phone).
 *
 * The old way compared the area with the window height from React Native.
 * That height means different things on different phones (with or without
 * the navigation buttons, gesture line or 3 buttons), so on some phones the
 * lift came out short. Here every number is measured on the same phone, in
 * the same way:
 *  - keyboardHeight: how much of the app's root the keyboard covers, from the
 *    keyboard library (its height is counted from the bottom of the root).
 *  - rootBottom / areaBottom: bottoms of the app's root view and of the area,
 *    both measured with measureInWindow, so any offset a phone adds to the
 *    measuring cancels out.
 * Pure, so it can be tested without a phone.
 */
export function keyboardLift(keyboardHeight: number, rootBottom: number, areaBottom: number): number {
  'worklet';
  const kb = Number.isFinite(keyboardHeight) ? Math.max(0, keyboardHeight) : 0;
  const gap = Number.isFinite(rootBottom - areaBottom) ? Math.max(0, rootBottom - areaBottom) : 0;
  return Math.max(0, Math.round(kb - gap));
}
