/**
 * Ionicons whose back and forward arrows turn around in right-to-left
 * languages. Screens do not import this file: the babel plugin points their
 * `import { Ionicons } from '@expo/vector-icons'` here.
 */
import React from 'react';
import { Platform } from 'react-native';
import { Ionicons as Base } from '@expo/vector-icons';
import { iconForDirection, isRtlLayout } from './direction';
import { useAppLang } from './store';

function TurningIcon(props: any) {
  useAppLang();
  // In a wide row or tile the browser would keep the icon at the left.
  const style = Platform.OS === 'web' && isRtlLayout() ? [{ textAlign: 'start' }, props.style] : props.style;
  return <Base {...props} name={iconForDirection(props.name)} style={style} />;
}

export const Ionicons = Object.assign(TurningIcon, {
  glyphMap: Base.glyphMap, font: Base.font, loadFont: Base.loadFont, getRawGlyphMap: Base.getRawGlyphMap,
}) as unknown as typeof Base;
