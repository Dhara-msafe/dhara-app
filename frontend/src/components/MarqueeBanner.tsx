/**
 * MarqueeBanner — scrolling verified-sources ticker.
 * Works like the disclaimer banners on ChatGPT / Claude.
 *
 * Usage:
 *   <MarqueeBanner />                          ← navy bg, white text
 *   <MarqueeBanner variant="light" />          ← light bg, navy text
 *   <MarqueeBanner speed={70} />               ← custom speed px/sec
 */
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Animated, StyleSheet, ScrollView, Platform } from 'react-native';
import { theme } from '../theme';
import { isRtlLayout } from '../lang/direction';
import { useAppLang } from '../lang/store';
import { translate } from '../lang/translate';

const ITEMS = [
  'Dhara answers drawn exclusively from official sources',
  'Bharatiya Nyaya Sanhita (BNS)',
  'Constitution of India',
  'Supreme Court judgments',
  'Ministry of Law & Justice',
  'National Legal Services Authority (NALSA)',
  'Not legal advice — consult a qualified advocate before acting',
  'Your data is encrypted and never shared with police or courts',
];

const SEP = '   ·   ';
// Single pass text
const BASE_SINGLE = ITEMS.join(SEP) + SEP;
// With a lead notice the strip carries the notice, then the official sources
// and the privacy line (owner, 8 Dec: sources scroll at the top again). The
// short "Not legal advice" item is left out because the lead already says it.
const BASE_AFTER_LEAD = ITEMS.filter((i) => !i.startsWith('Not legal advice')).join(SEP) + SEP;

// Light red "notice" look (owner, 5 Dec): the legal disclaimer scrolls at the
// top of Ask instead of taking four lines above the tab bar.
const NOTICE = { bg: '#FDECEC', text: '#7F1D1D', border: '#EFC7C7' };

interface Props {
  speed?: number;     // pixels per second (default 52)
  variant?: 'dark' | 'light' | 'notice';
  /** Text that scrolls first, before the verified-sources items. */
  lead?: string;
  testID?: string;
}

// Web: the browser moves the strip itself (a CSS animation), so it keeps
// scrolling while the page is busy with an answer, a popup or the keyboard.
// The row is exactly two copies wide, so -50% is one full pass.
const WEB = Platform.OS === 'web';
const WEB_ANIM = 'dhara-marquee';
const WEB_ANIM_RTL = 'dhara-marquee-rtl';
function ensureWebKeyframes() {
  const doc: any = (globalThis as any).document;
  if (!doc || doc.getElementById(WEB_ANIM)) return;
  const el = doc.createElement('style');
  el.id = WEB_ANIM;
  el.textContent = `@keyframes ${WEB_ANIM}{from{transform:translateX(0)}to{transform:translateX(-50%)}}`
    + `@keyframes ${WEB_ANIM_RTL}{from{transform:translateX(0)}to{transform:translateX(50%)}}`;
  doc.head.appendChild(el);
}

export function MarqueeBanner({ speed = 52, variant = 'dark', lead, testID }: Props) {
  const lang = useAppLang();
  // An Urdu line starts at the right, so the strip moves to the right.
  const rtl = isRtlLayout();
  const SINGLE = (lead ? lead + SEP + BASE_AFTER_LEAD : BASE_SINGLE)
    .split(SEP).map((item) => translate(item, lang)).join(SEP);
  const translateX = useRef(new Animated.Value(0)).current;
  const [singleWidth, setSingleWidth] = useState(0);
  const animRef = useRef<Animated.CompositeAnimation | null>(null);

  const isDark = variant === 'dark';
  const isNotice = variant === 'notice';
  const bg  = isNotice ? NOTICE.bg     : isDark ? theme.colors.primary     : theme.colors.surfaceSecondary;
  const tc  = isNotice ? NOTICE.text   : isDark ? 'rgba(255,255,255,0.82)' : theme.colors.onSurfaceTertiary;
  const dot = isNotice ? NOTICE.border : isDark ? 'rgba(255,255,255,0.30)' : theme.colors.border;

  // The text changes with the language, so measure it again.
  useEffect(() => { setSingleWidth(0); }, [SINGLE]);

  useEffect(() => {
    if (singleWidth <= 0) return;
    if (WEB) { ensureWebKeyframes(); return; }
    // Stop any previous animation cleanly
    animRef.current?.stop();
    translateX.setValue(0);

    const duration = (singleWidth / speed) * 1000;

    const anim = Animated.loop(
      Animated.timing(translateX, {
        toValue: rtl ? singleWidth : -singleWidth,
        duration,
        useNativeDriver: true,
      })
    );
    animRef.current = anim;
    anim.start();

    return () => {
      animRef.current?.stop();
    };
  }, [singleWidth, speed, translateX, rtl]);

  return (
    <View
      testID={testID}
      style={[styles.wrap, isNotice && styles.wrapNotice, { backgroundColor: bg, borderBottomColor: dot }]}
      pointerEvents="none"
    >
      {/* B-75 (21 Nov retest): the ticker text appeared THREE times on web
          (page text / screen readers): this measurer stayed mounted forever
          next to the two loop copies. It is now removed once measured, and
          the second loop copy is hidden from assistive tech, so exactly one
          readable copy exists. */}
      {/* ── Invisible horizontal scroll to measure real text width ────────── */}
      {singleWidth === 0 && (
        <ScrollView
          horizontal
          scrollEnabled={false}
          showsHorizontalScrollIndicator={false}
          style={styles.measurer}
          aria-hidden
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Text
            style={[styles.text, { color: tc }]}
            onLayout={(e) => {
              const w = e.nativeEvent.layout.width;
              if (w > 0 && singleWidth === 0) setSingleWidth(w);
            }}
          >
            {SINGLE}
          </Text>
        </ScrollView>
      )}

      {/* ── Animated doubled ticker (seamless loop via translate) ─────────── */}
      {singleWidth > 0 && (
        <Animated.View
          style={[styles.row, WEB
            ? ({
                width: singleWidth * 2,
                animationName: rtl ? WEB_ANIM_RTL : WEB_ANIM,
                animationDuration: `${Math.round((singleWidth / speed) * 1000)}ms`,
                animationTimingFunction: 'linear',
                animationIterationCount: 'infinite',
              } as any)
            : { transform: [{ translateX }] }]}
        >
          <Text style={[styles.text, { color: tc, width: singleWidth }]}>
            {SINGLE}
          </Text>
          {/* Visual-only duplicate for the seamless loop. */}
          <Text
            style={[styles.text, { color: tc, width: singleWidth }]}
            aria-hidden
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {SINGLE}
          </Text>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    height: 27,
    overflow: 'hidden',
    justifyContent: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  wrapNotice: {
    height: 30,
    borderBottomWidth: 1,
  },
  measurer: {
    position: 'absolute',
    opacity: 0,
    top: 0,
    left: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  text: {
    fontSize: 12,
    letterSpacing: 0.12,
    paddingHorizontal: 14,
    lineHeight: 24,
    flexShrink: 0,
  },
});
