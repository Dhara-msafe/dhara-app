/**
 * One-line first-time tip at the top of a tab (Batch A, owner 20 Dec 2026).
 * Replaces the Home guide's menu-bar boxes: the first time someone opens
 * Rights, My files or Me, one small gold-edged line says what lives there.
 * It fades after 6 seconds or a tap, and never shows again (Me > Take the
 * app tour > Everything brings it back; Skip tour turns it off).
 */
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from 'expo-router';
import { useAuth } from '@/src/auth';
import { theme } from '@/src/theme';
import { FONT_SCALE_CAP } from '@/src/ui/sizeClass';
import { guideLang } from './guideStrings';
import { guideExtra, type GuideExtra } from './guideExtra';
import { guideBlocked, markTipSeen, tipShouldShow } from './guideRegistry';

const c = theme.colors;
const SHOW_MS = 6000;

/** `flush`: the parent already has side padding. */
export function FirstTip({ name, text, flush }: { name: string; text: keyof GuideExtra; flush?: boolean }) {
  const focused = useIsFocused();
  const { language } = useAuth();
  const X = guideExtra(language?.code);
  const rtl = guideLang(language?.code).rtl;
  const [show, setShow] = useState(false);
  const fade = useRef(new Animated.Value(0)).current;
  const native = Platform.OS !== 'web';

  useEffect(() => {
    if (!focused || show) return;
    let off = false;
    (async () => {
      if (!(await tipShouldShow(name))) return;
      while (!off && guideBlocked()) await new Promise((r) => setTimeout(r, 400));
      if (off) return;
      markTipSeen(name);
      setShow(true);
      Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: native }).start();
      AccessibilityInfo.announceForAccessibility?.(X[text]);
    })();
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused, name]);

  const hide = () => Animated.timing(fade, { toValue: 0, duration: 220, useNativeDriver: native }).start(() => setShow(false));
  useEffect(() => {
    if (!show) return;
    const t = setTimeout(hide, SHOW_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  if (!show) return null;
  return (
    <Animated.View style={[st.wrap, flush && { paddingHorizontal: 0, paddingTop: 0, marginBottom: 12 }, { opacity: fade }]} testID={`first-tip-${name}`}>
      <Pressable onPress={hide} accessibilityRole="button" accessibilityLabel={X[text]} style={[st.tip, rtl && { flexDirection: 'row-reverse' }]}>
        <View style={st.mark}><Text style={st.markText} maxFontSizeMultiplier={1}>D</Text></View>
        <Text style={[st.text, rtl && { textAlign: 'right', writingDirection: 'rtl' }]} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>{X[text]}</Text>
        <Ionicons name="close" size={16} color="#5C6B7A" />
      </Pressable>
    </Animated.View>
  );
}

const st = StyleSheet.create({
  wrap: { paddingHorizontal: 16, paddingTop: 8 },
  tip: {
    flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#FFFFFF', borderRadius: 12,
    borderLeftWidth: 4, borderLeftColor: c.gold, paddingVertical: 10, paddingHorizontal: 12,
    ...Platform.select({
      web: { boxShadow: '0 4px 14px rgba(8,43,79,0.12)' } as any,
      default: { shadowColor: '#082B4F', shadowOpacity: 0.12, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 3 },
    }),
  },
  mark: { width: 18, height: 18, borderRadius: 5, backgroundColor: c.navy, alignItems: 'center', justifyContent: 'center' },
  markText: { color: c.gold, fontSize: 10, fontWeight: '900' },
  text: { flex: 1, fontSize: 13.5, lineHeight: 19, color: c.navy, fontWeight: '600' },
});
