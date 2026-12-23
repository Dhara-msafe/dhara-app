/**
 * Android: the keyboard's height while it is open, 0 when closed. Set when
 * the keyboard STARTS opening (keyboard library events), so the screen gets
 * its final size once instead of jumping after the keyboard has finished.
 * Other platforms: always 0 (iOS screens keep their own handling, web is
 * handled by the browser).
 */
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { KeyboardEvents } from 'react-native-keyboard-controller';

export function useAndroidKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const open = (e: { height?: number }) => setHeight(Math.max(0, e?.height ?? 0));
    const close = () => setHeight(0);
    const subs = [
      KeyboardEvents.addListener('keyboardWillShow', open),
      // A keyboard can change height while open (emoji, clipboard, word bar).
      KeyboardEvents.addListener('keyboardDidShow', open),
      KeyboardEvents.addListener('keyboardWillHide', close),
      KeyboardEvents.addListener('keyboardDidHide', close),
    ];
    return () => subs.forEach((s) => s.remove());
  }, []);
  return height;
}
