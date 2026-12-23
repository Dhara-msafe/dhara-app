/**
 * Owner's call (APK test, 9 Dec 2026): the phone's own status bar (clock,
 * battery) stays the phone's, like in other apps. Our navy headers start
 * below it instead of being painted behind it.
 *
 * On Android / iOS, PhoneStatusBarSpace pushes the whole app down by the
 * status-bar height over a light strip (dark icons, root <StatusBar
 * style="dark">), and tells every screen below that the top inset is 0, so
 * headers that add insets.top do not add it twice. Native SafeAreaViews
 * measure their real position, so they already see no overlap.
 *
 * React Native <Modal>s are drawn over the whole screen, status bar
 * included, so the Modal getter on the react-native module is wrapped to
 * hand its children the REAL insets again.
 *
 * Android bottom (owner's report, 11 Dec 2026): Android 15+ draws apps
 * edge to edge, so the phone's Home / Back / Recents buttons floated over the
 * app as see-through "glass" and covered buttons, the menu bar and sheets.
 * On Android the app now also stops above the phone's navigation buttons:
 * the root is padded by the bottom inset over the same light strip (dark
 * buttons, like the status bar), and screens are told the bottom inset is 0.
 * Modals get the same treatment: their content stops above the buttons.
 * iOS keeps drawing behind its thin home indicator, as iOS apps do.
 *
 * Web is unchanged. Import this module before anything renders (it is
 * imported by app/_layout.tsx).
 */
import React, { createContext, useContext, useRef, type ReactNode } from 'react';
import { KeyboardRootContext, type Measurable } from './keyboardRoot';
import { Platform, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';
import { theme } from '../theme';

const RealInsetsContext = createContext<EdgeInsets | null>(null);

/** Bottom space the root keeps clear for the phone's navigation buttons. */
export function padBottom(insets: { bottom: number }, os: string = Platform.OS): number {
  return os === 'android' ? insets.bottom : 0;
}

export function PhoneStatusBarSpace({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  // The app's root: keyboard-aware screens measure its bottom (keyboardLift.ts).
  const rootRef = useRef<Measurable>(null);
  if (Platform.OS === 'web') return <View style={{ flex: 1 }}>{children}</View>;
  return (
    <KeyboardRootContext.Provider value={rootRef}>
    <RealInsetsContext.Provider value={insets}>
      <View ref={rootRef as any} collapsable={false} style={{ flex: 1, paddingTop: insets.top, paddingBottom: padBottom(insets), backgroundColor: theme.colors.background }}>
        <SafeAreaInsetsContext.Provider value={{ ...insets, top: 0, bottom: insets.bottom - padBottom(insets) }}>
          {children}
        </SafeAreaInsetsContext.Provider>
      </View>
    </RealInsetsContext.Provider>
    </KeyboardRootContext.Provider>
  );
}

let installed = false;
function installModalInsets(): void {
  if (installed || Platform.OS === 'web') return;
  installed = true;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const RN = require('react-native');
    const Inner = RN.Modal;
    const ModalWithRealInsets = (props: any) => {
      const real = useContext(RealInsetsContext);
      let children = props.children;
      if (real) {
        const pb = padBottom(real);
        children = React.createElement(SafeAreaInsetsContext.Provider, { value: { ...real, bottom: real.bottom - pb } }, children);
        // Android: keep sheets and buttons above the phone's Home / Back buttons.
        if (pb > 0) children = React.createElement(View, { style: { flex: 1, paddingBottom: pb } }, children);
      }
      return React.createElement(Inner, { ...props }, children);
    };
    ModalWithRealInsets.displayName = 'Modal';
    Object.keys(Inner).forEach((k) => {
      if (!(k in ModalWithRealInsets)) (ModalWithRealInsets as any)[k] = Inner[k];
    });
    Object.defineProperty(RN, 'Modal', { configurable: true, enumerable: true, get: () => ModalWithRealInsets });
  } catch {
    // Module shape changed: modals then keep top inset 0 (content may sit under the clock).
  }
}

installModalInsets();
