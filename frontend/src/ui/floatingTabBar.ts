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

export const FLOAT_BAR_HEIGHT = 60;
export const FLOAT_BAR_SIDE = 16;

/** Distance from the bottom of the screen to the bottom of the bar. */
export function floatingBarBottom(insetBottom: number): number {
  // On phones with a home indicator the bar sits partly inside that inset,
  // as system bars do; otherwise it keeps a small gap from the edge.
  // Owner, 6 Dec: sit low, just clear of the home indicator.
  return Math.max(insetBottom - 21, 8);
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
