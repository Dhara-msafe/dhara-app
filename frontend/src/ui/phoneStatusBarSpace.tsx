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
 * Web is unchanged. Import this module before anything renders (it is
 * imported by app/_layout.tsx).
 */
import React, { createContext, useContext, type ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';
import { theme } from '../theme';

const RealInsetsContext = createContext<EdgeInsets | null>(null);

export function PhoneStatusBarSpace({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  if (Platform.OS === 'web') return <View style={{ flex: 1 }}>{children}</View>;
  return (
    <RealInsetsContext.Provider value={insets}>
      <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: theme.colors.background }}>
        <SafeAreaInsetsContext.Provider value={{ ...insets, top: 0 }}>
          {children}
        </SafeAreaInsetsContext.Provider>
      </View>
    </RealInsetsContext.Provider>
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
      const children = real
        ? React.createElement(SafeAreaInsetsContext.Provider, { value: real }, props.children)
        : props.children;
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
