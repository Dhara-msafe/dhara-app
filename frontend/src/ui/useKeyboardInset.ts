/**
 * Keyboard height for screens that float a sheet over the page.
 *
 * - `open`: the on-screen keyboard is up (phones and the web home-screen app).
 * - `webInset`: on web only, how many pixels of the window the keyboard covers.
 *   Browsers on phones (iPhone Safari especially) do not shrink fixed layers
 *   when the keyboard opens, so a bottom sheet must be lifted by this much.
 *   On phones (native) this is 0: KeyboardAvoidingView does the lifting.
 */
import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';
import { keyboardOverlap } from './keyboardOverlap';

export { keyboardOverlap };

export function useKeyboardInset(): { open: boolean; webInset: number } {
  const [open, setOpen] = useState(false);
  const [webInset, setWebInset] = useState(0);
  useEffect(() => {
    if (Platform.OS === 'web') {
      const w: any = globalThis as any;
      const vv: any = w.visualViewport;
      if (!vv) return undefined;
      const read = () => {
        const px = keyboardOverlap(w.innerHeight, vv.height, vv.offsetTop || 0);
        setWebInset(px);
        setOpen(px > 0);
      };
      vv.addEventListener('resize', read);
      vv.addEventListener('scroll', read);
      read();
      return () => { vv.removeEventListener('resize', read); vv.removeEventListener('scroll', read); };
    }
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setOpen(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setOpen(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return { open, webInset };
}
