import React from 'react';
import { Platform, View } from 'react-native';
import { isRtlLanguage } from './rtl';
import { useAppLang } from './store';

/** Tells every screen inside it which side a line starts on. */
export function DirectionRoot({ children }: { children: React.ReactNode }) {
  const rtl = isRtlLanguage(useAppLang());
  const web = Platform.OS === 'web' ? { dir: rtl ? 'rtl' : 'ltr' } : {};
  return <View style={{ flex: 1 }} {...web}>{children}</View>;
}
