/**
 * Real blur behind the floating menu bar on Android (owner, 11 Dec 2026:
 * "more glassy, like a liquid glass").
 *
 * On Android, expo-blur only blurs what sits inside a <BlurTargetView>, and
 * the BlurView must be outside it. Each tab screen is wrapped in its own
 * target (Tabs `screenLayout`), the targets are kept by route key, and the
 * menu bar blurs the target of the screen that is showing. iOS blurs the
 * real background without a target; web uses CSS backdrop-filter. Weak
 * phones ("lite" glass, src/ui/glassGate.ts) skip all of this.
 */
import React, { createContext, useCallback, useContext, useMemo, useRef, type ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { BlurTargetView } from 'expo-blur';
import { useGlassLevel } from './glassGate';

type TargetRef = React.RefObject<React.ComponentRef<typeof View> | null>;
type Registry = { refFor: (key: string) => TargetRef };

const TabBlurTargets = createContext<Registry | null>(null);

export function TabBlurTargetProvider({ children }: { children: ReactNode }) {
  const refs = useRef(new Map<string, TargetRef>());
  const refFor = useCallback((key: string) => {
    let r = refs.current.get(key);
    if (!r) { r = React.createRef() as TargetRef; refs.current.set(key, r); }
    return r;
  }, []);
  const value = useMemo(() => ({ refFor }), [refFor]);
  return <TabBlurTargets.Provider value={value}>{children}</TabBlurTargets.Provider>;
}

/** Blur needs a target only on Android. */
export const TAB_BLUR_TARGETS = Platform.OS === 'android';

/** Tabs `screenLayout`: wraps one tab screen so the menu bar can blur it. */
export function TabBlurScreen({ routeKey, children }: { routeKey: string; children: ReactNode }) {
  const reg = useContext(TabBlurTargets);
  const lite = useGlassLevel() === 'lite';
  if (!TAB_BLUR_TARGETS || !reg || lite) return <>{children}</>;
  return (
    <BlurTargetView ref={reg.refFor(routeKey)} style={{ flex: 1 }} collapsable={false}>
      {children}
    </BlurTargetView>
  );
}

/** The target for the screen that is showing (Android), else undefined. */
export function useTabBlurTarget(routeKey: string): TargetRef | undefined {
  const reg = useContext(TabBlurTargets);
  if (!TAB_BLUR_TARGETS || !reg) return undefined;
  return reg.refFor(routeKey);
}
