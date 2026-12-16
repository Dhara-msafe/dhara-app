/** Pixels of the window the phone keyboard covers (0 when it's only browser bars). */
export function keyboardOverlap(innerHeight: number, vvHeight: number, vvOffsetTop: number): number {
  const covered = Math.round(innerHeight - vvHeight - vvOffsetTop);
  // Small differences are browser bars, not a keyboard.
  return covered > 120 ? covered : 0;
}
