/**
 * 14 Dec 2026 (owner's APK report: the Ask header had a tall empty navy band
 * above it). The app is already pushed below the phone's status bar by
 * PhoneStatusBarSpace, which tells screens the top inset is 0. The native
 * SafeAreaView from react-native-safe-area-context measures the window
 * itself and still added the status-bar height again on some screens.
 *
 * This SafeAreaView reads the insets from context instead (top 0 on phones,
 * real values on web and inside modals), so the space is added once. Same
 * props as the library's: edges (array or object form) and mode padding.
 */
import React from 'react';
import { StyleSheet, View, type ViewProps } from 'react-native';
import { useSafeAreaInsets, type Edge } from 'react-native-safe-area-context';

type EdgeList = readonly Edge[];
type EdgeMap = Partial<Record<Edge, 'off' | 'additive' | 'maximum'>>;

export type SafeAreaViewProps = ViewProps & {
  edges?: EdgeList | EdgeMap;
  mode?: 'padding' | 'margin';
  children?: React.ReactNode;
};

const ALL: Edge[] = ['top', 'right', 'bottom', 'left'];
const KEY: Record<Edge, 'Top' | 'Right' | 'Bottom' | 'Left'> = { top: 'Top', right: 'Right', bottom: 'Bottom', left: 'Left' };

function edgeModes(edges: SafeAreaViewProps['edges']): Partial<Record<Edge, 'additive' | 'maximum'>> {
  if (!edges) return { top: 'additive', right: 'additive', bottom: 'additive', left: 'additive' };
  if (Array.isArray(edges)) {
    const out: Partial<Record<Edge, 'additive'>> = {};
    (edges as EdgeList).forEach((e) => { out[e] = 'additive'; });
    return out;
  }
  const out: Partial<Record<Edge, 'additive' | 'maximum'>> = {};
  ALL.forEach((e) => { const m = (edges as EdgeMap)[e]; if (m && m !== 'off') out[e] = m; });
  return out;
}

export function SafeAreaView({ edges, mode = 'padding', style, ...rest }: SafeAreaViewProps) {
  const insets = useSafeAreaInsets();
  const flat = (StyleSheet.flatten(style) || {}) as Record<string, any>;
  const modes = edgeModes(edges);
  const extra: Record<string, number> = {};
  ALL.forEach((e) => {
    const m = modes[e];
    if (!m) return;
    const side = KEY[e];
    const axis = e === 'top' || e === 'bottom' ? 'Vertical' : 'Horizontal';
    const base = Number(flat[`${mode}${side}`] ?? flat[`${mode}${axis}`] ?? flat[mode] ?? 0) || 0;
    const inset = insets[e] || 0;
    extra[`${mode}${side}`] = m === 'maximum' ? Math.max(base, inset) : base + inset;
  });
  return <View {...rest} style={[style, extra]} />;
}

export default SafeAreaView;
