/**
 * Floating glass menu bar (owner, 6 Dec): the five-tab bar is a rounded glass
 * pill that floats over the screen instead of a full-width strip.
 *
 * Because it floats, screens must leave room for it themselves:
 *  - Home, Rights, My files and Me scroll underneath the glass and add
 *    `useFloatingBarSpace()` to the end of their scroll content.
 *  - Every other tab-group screen (Ask and the legacy ones) simply stops above
 *    the bar (scene padding in app/(tabs)/_layout.tsx).
 */
import { useEffect, useState } from 'react';
import { Keyboard, Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardEvents } from 'react-native-keyboard-controller';

export const FLOAT_BAR_HEIGHT = 60;

/**
 * Gap between the bar and the left/right screen edges. It follows the width
 * of the phone it opens on (owner, 6 Dec), so the pill keeps the same
 * proportions on a small phone and a large one and stays clear of the
 * rounded screen corners.
 */
export function floatingBarSide(screenWidth: number): number {
  return Math.round(Math.min(24, Math.max(12, screenWidth * 0.041)));
}

/** Distance from the bottom of the screen to the bottom of the bar. */
export function floatingBarBottom(insetBottom: number, os: string = Platform.OS): number {
  // Android (APK test, 9 Dec 2026): the bottom inset is the system navigation
  // bar (3 buttons ~48, gesture line ~24). It is solid, so the menu bar must
  // sit fully above it; tucking 18 into it hid the tab labels behind the
  // Back/Home buttons.
  if (os === 'android') return insetBottom + 10;
  // iPhone: the inset is the thin home indicator, so sit just above it.
  // Phones without one get a plain, even gap.
  return insetBottom > 0 ? Math.max(insetBottom - 18, 12) : 14;
}

/** True while the on-screen keyboard is open (the bar hides then). */
export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (Platform.OS === 'web') {
      // backend/webapp/app-shell.js marks <html> while the phone keyboard is up.
      const doc: any = (globalThis as any).document;
      const MO: any = (globalThis as any).MutationObserver;
      if (!doc || !MO) return undefined;
      const read = () => setOpen(doc.documentElement.classList.contains('dhara-kb'));
      const mo = new MO(read);
      mo.observe(doc.documentElement, { attributes: true, attributeFilter: ['class'] });
      read();
      return () => mo.disconnect();
    }
    if (Platform.OS === 'android') {
      // 23 Dec 2026: hide the menu bar when the keyboard STARTS opening
      // (keyboard library's events), so the screen gets its final size
      // before the typing bar is lifted, on every phone.
      const show = KeyboardEvents.addListener('keyboardWillShow', () => setOpen(true));
      const hide = KeyboardEvents.addListener('keyboardWillHide', () => setOpen(false));
      return () => { show.remove(); hide.remove(); };
    }
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setOpen(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setOpen(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return open;
}

/** Room a screen must leave at its bottom so nothing hides behind the bar. */
export function useFloatingBarSpace(): number {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const kb = useKeyboardOpen();
  // Wide web has the sidebar instead of the bar.
  if (Platform.OS === 'web' && width >= 1200) return 0;
  if (kb) return 0;
  return FLOAT_BAR_HEIGHT + floatingBarBottom(insets.bottom) + 10;
}
