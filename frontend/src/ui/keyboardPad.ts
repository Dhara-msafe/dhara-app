/**
 * Android keyboard, one rule for the whole app (23 Dec 2026, Callistus: "check
 * all the phones and their keyboard layout ... make the app flexible").
 *
 * Android 15+ draws apps edge to edge and no longer shrinks the app when the
 * keyboard opens, so on new phones (Samsung One UI 7, Pixel, new vivo/OPPO/
 * Xiaomi) typing boxes in the lower half went behind the keyboard, and the Ask
 * typing bar sat half under it. Older phones still shrank the app, so the same
 * screen looked fine on one phone and broken on another.
 *
 * Now the app does the shrinking itself, the same way on every phone: the
 * app's root (and every pop-up) keeps its bottom clear of whichever is taller,
 * the phone's navigation buttons or the keyboard. Scrolling screens then
 * scroll the tapped box into view on their own (Android's ScrollView does this
 * when it gets shorter), and bottom typing bars sit right on the keyboard.
 *
 * keyboardHeight comes from the keyboard library and is measured from the
 * bottom of the app's root, so it already fits Gboard, the Samsung keyboard
 * with its toolbar, SwiftKey, Indian-language keyboards with a word bar,
 * emoji / clipboard panels, gesture line or 3 buttons. A floating or split
 * keyboard reports 0, so nothing jumps.
 */
export function rootBottomPad(navButtonsPad: number, keyboardHeight: number): number {
  const nav = Number.isFinite(navButtonsPad) ? Math.max(0, navButtonsPad) : 0;
  const kb = Number.isFinite(keyboardHeight) ? Math.max(0, keyboardHeight) : 0;
  return Math.round(Math.max(nav, kb));
}
