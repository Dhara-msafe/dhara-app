/**
 * Android: keeps a screen's bottom (the Ask typing bar, a form's last field)
 * right on top of the keyboard on every phone and keyboard: Samsung, Pixel,
 * Gboard, SwiftKey, suggestion rows, gesture line or 3 buttons.
 *
 * It pads its own bottom by keyboardLift(): the keyboard's height minus any
 * space already below this view inside the app's root, all measured on the
 * phone itself. It re-measures when it is laid out again (the menu bar hiding
 * makes it taller) and when the keyboard starts and finishes opening, so a
 * taller or shorter keyboard (emoji, clipboard, one-handed) is followed too.
 *
 * iOS and web keep what they had (callers pick); this view is only used on
 * Android.
 */
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Reanimated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { KeyboardEvents, useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { keyboardLift } from '../ui/keyboardLift';
import { useKeyboardRoot, type Measurable } from '../ui/keyboardRoot';

type Props = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

export function KeyboardLiftView({ children, style, testID }: Props) {
  const rootRef = useKeyboardRoot();
  const selfRef = useRef<Measurable>(null);
  const rootBottom = useSharedValue(0);
  const selfBottom = useSharedValue(0);
  const { height } = useReanimatedKeyboardAnimation();

  const measure = useCallback(() => {
    const self = selfRef.current;
    if (!self) return;
    self.measureInWindow((_x, y, _w, h) => {
      selfBottom.value = y + h;
      const root = rootRef?.current;
      if (!root) { rootBottom.value = y + h; return; }
      root.measureInWindow((_rx, ry, _rw, rh) => { rootBottom.value = ry + rh; });
    });
  }, [rootRef, rootBottom, selfBottom]);

  useEffect(() => {
    const subs = [
      KeyboardEvents.addListener('keyboardWillShow', measure),
      KeyboardEvents.addListener('keyboardDidShow', measure),
    ];
    return () => subs.forEach((s) => s.remove());
  }, [measure]);

  const lifted = useAnimatedStyle(() => ({
    // height is negative while the keyboard is up.
    paddingBottom: keyboardLift(-height.value, rootBottom.value, selfBottom.value),
  }));

  return (
    <Reanimated.View ref={selfRef as any} style={[style, lifted]} onLayout={measure} collapsable={false} testID={testID}>
      {children}
    </Reanimated.View>
  );
}
