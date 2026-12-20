/**
 * Screen guide (coach marks): the first time a screen opens after install,
 * the screen dims, one part is ringed in gold and a small box explains it
 * ("1 of 6", Skip tour / Back / Next). Text follows the language the person
 * picked (src/guide/guideStrings.ts). Owner, 20 Dec 2026.
 *
 * Usage on a screen:
 *   <View ref={guideRef('home.mic')}>...</View>
 *   <ScreenGuide screen="home" steps={[{ target: 'home.mic', key: 'h2' }]} />
 *
 * - Steps whose part is not on screen (hidden, not built for this person)
 *   are left out and the count adjusts.
 * - Waits while the language picker or the Shield PIN is open.
 * - Skip tour = no guide on any screen again. Done or the phone's Back
 *   button = this screen is done.
 * - `inline` draws inside the parent (for parts inside a pop-up Modal).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import { useIsFocused } from 'expo-router';
import { useAuth } from '@/src/auth';
import { theme } from '@/src/theme';
import { FONT_SCALE_CAP } from '@/src/ui/sizeClass';
import { guideLang, type GuideBoxKey } from './guideStrings';
import { guideBlocked, guideShouldShow, markGuideSeen, measureGuideTarget, turnGuideOff, type Rect } from './guideRegistry';

const c = theme.colors;
const PAD = 6;
const DIM = 'rgba(4, 18, 36, 0.72)';

export type GuideStep = { target: string; key: GuideBoxKey };

type Props = {
  screen: string;
  steps: GuideStep[];
  /** false while the screen is still loading its parts. */
  ready?: boolean;
  /** The screen's ScrollView, to bring a part into view before pointing at it. */
  scrollRef?: React.RefObject<ScrollViewInstance | null>;
  /** The ScrollView's current offset (kept up to date by the screen's onScroll). */
  scrollYRef?: React.MutableRefObject<number>;
  inline?: boolean;
  /** Called once the guide is over for this visit: finished, skipped, or
   * not needed (already seen / nothing to point at). Not called when the
   * person leaves the screen mid-tour. */
  onClose?: () => void;
};

/** For a screen's ScrollView: `ref`, `onScroll`, and what to pass to ScreenGuide. */
export function useGuideScroll() {
  const ref = useRef<ScrollViewInstance>(null);
  const y = useRef(0);
  const onScroll = useCallback((e: { nativeEvent: { contentOffset: { y: number } } }) => { y.current = e.nativeEvent.contentOffset.y; }, []);
  return { ref, y, onScroll };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function ScreenGuide({ screen, steps, ready = true, scrollRef, scrollYRef, inline, onClose }: Props) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const focused = useIsFocused();
  const { language } = useAuth();
  const L = guideLang(language?.code);
  const { width: winW, height: winH } = useWindowDimensions();

  const [list, setList] = useState<GuideStep[] | null>(null);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const alive = useRef(true);
  const stepsKey = steps.map((s) => s.target).join('|');

  // Start: first open of this screen, nothing covering it.
  useEffect(() => {
    alive.current = true;
    if (!focused || !ready || list) return;
    let cancelled = false;
    (async () => {
      if (!(await guideShouldShow(screen))) { if (!cancelled) onCloseRef.current?.(); return; }
      await wait(900); // let the screen settle
      while (!cancelled && guideBlocked()) await wait(400);
      if (cancelled) return;
      await wait(300);
      // The screen may still be loading its parts: look a few times.
      let found: GuideStep[] = [];
      for (let tries = 0; tries < 6 && !cancelled; tries++) {
        found = [];
        for (const s of steps) {
          if (await measureGuideTarget(s.target)) found.push(s);
        }
        if (found.length) break;
        await wait(1500);
      }
      if (cancelled) return;
      if (!found.length) { onCloseRef.current?.(); return; }
      while (!cancelled && guideBlocked()) await wait(400);
      if (cancelled) return;
      if (!(await guideShouldShow(screen))) { onCloseRef.current?.(); return; }
      setIndex(0);
      setList(found);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused, ready, screen, stepsKey]);

  useEffect(() => () => { alive.current = false; }, []);

  // Leaving the screen (or something else opening on it) mid-tour: close
  // it; it shows again next time.
  useEffect(() => {
    if ((!focused || !ready) && list) { setList(null); setRect(null); }
  }, [focused, ready, list]);

  // Point at the current part (scroll it into view first when needed).
  const place = useCallback(async (step: GuideStep) => {
    setRect(null);
    let r = await measureGuideTarget(step.target);
    if (!r) return null;
    const top = winH * 0.16;
    const bottom = winH * 0.84;
    if (scrollRef?.current && (r.y < top || r.y + r.h > bottom)) {
      const cur = scrollYRef?.current ?? 0;
      const to = Math.max(0, cur + r.y - winH * 0.3);
      scrollRef.current.scrollTo({ y: to, animated: true });
      if (scrollYRef) scrollYRef.current = to;
      await wait(380);
      r = await measureGuideTarget(step.target);
    }
    if (alive.current) setRect(r);
    return r;
  }, [winH, scrollRef, scrollYRef]);

  useEffect(() => {
    if (!list) return;
    const step = list[index];
    if (!step) return;
    let stop = false;
    place(step).then((r) => {
      if (stop || r) return;
      // The part went away (e.g. the list changed): skip it.
      if (index < list.length - 1) setIndex(index + 1); else finish(false);
    });
    return () => { stop = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, index, winW, winH]);

  const finish = (skipAll: boolean) => {
    markGuideSeen(screen);
    if (skipAll) turnGuideOff();
    setList(null);
    setRect(null);
    onCloseRef.current?.();
  };

  if (!list || !focused || !ready) return null;
  const step = list[index];
  const box = step ? L.boxes[step.key] : null;
  const last = index === list.length - 1;

  const body = (
    <View style={StyleSheet.absoluteFill} testID={`guide-${screen}`} accessibilityViewIsModal>
      {rect ? <Spotlight rect={rect} winW={winW} winH={winH} /> : <View style={[StyleSheet.absoluteFill, { backgroundColor: DIM }]} />}
      {rect && box && (
        <GuideBox
          rect={rect}
          winW={winW}
          winH={winH}
          rtl={L.rtl}
          title={box.title}
          body={box.body}
          count={L.ui.of.replace('{n}', String(index + 1)).replace('{t}', String(list.length))}
          skip={L.ui.skip}
          back={index > 0 ? L.ui.back : null}
          next={last ? L.ui.done : L.ui.next}
          onSkip={() => finish(true)}
          onBack={() => setIndex(Math.max(0, index - 1))}
          onNext={() => (last ? finish(false) : setIndex(index + 1))}
        />
      )}
    </View>
  );

  if (inline) {
    return <View style={[StyleSheet.absoluteFill, { zIndex: 1000, elevation: 1000 }]}>{body}</View>;
  }
  return (
    <Modal transparent visible animationType="fade" statusBarTranslucent onRequestClose={() => finish(false)}>
      {body}
    </Modal>
  );
}

/** Dims everything except the part, which gets a gold ring. */
function Spotlight({ rect, winW, winH }: { rect: Rect; winW: number; winH: number }) {
  const x = Math.max(0, rect.x - PAD);
  const y = Math.max(0, rect.y - PAD);
  const w = Math.min(winW - x, rect.w + PAD * 2);
  const h = Math.min(winH - y, rect.h + PAD * 2);
  // Taps on the dim area do nothing (only the box's buttons move the tour).
  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={[st.dim, { left: 0, top: 0, width: winW, height: y }]} />
      <View style={[st.dim, { left: 0, top: y + h, width: winW, height: Math.max(0, winH - y - h) }]} />
      <View style={[st.dim, { left: 0, top: y, width: x, height: h }]} />
      <View style={[st.dim, { left: x + w, top: y, width: Math.max(0, winW - x - w), height: h }]} />
      <View pointerEvents="none" style={[st.ring, { left: x, top: y, width: w, height: h }]} />
      {/* Blocks taps on the part itself so the tour stays in control. */}
      <View style={{ position: 'absolute', left: x, top: y, width: w, height: h }} />
    </View>
  );
}

function GuideBox(p: {
  rect: Rect; winW: number; winH: number; rtl: boolean; title: string; body: string; count: string;
  skip: string; back: string | null; next: string;
  onSkip: () => void; onBack: () => void; onNext: () => void;
}) {
  const width = Math.min(360, p.winW - 32);
  const left = Math.min(Math.max(16, p.rect.x + p.rect.w / 2 - width / 2), p.winW - width - 16);
  const below = p.rect.y + p.rect.h / 2 < p.winH / 2;
  const pos = below
    ? { top: Math.min(p.rect.y + p.rect.h + PAD + 12, p.winH - 140) }
    : { bottom: Math.min(p.winH - p.rect.y + PAD + 12, p.winH - 140) };
  const dir = p.rtl ? ({ writingDirection: 'rtl', textAlign: 'right' } as const) : null;
  return (
    <View style={[st.box, { width, left }, pos]} testID="guide-box">
      <Text style={[st.count, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{p.count}</Text>
      <Text style={[st.title, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body} accessibilityRole="header">{p.title}</Text>
      <Text style={[st.body, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>{p.body}</Text>
      <View style={[st.row, p.rtl && { flexDirection: 'row-reverse' }]}>
        <Pressable onPress={p.onSkip} hitSlop={8} accessibilityRole="button" testID="guide-skip" style={st.skip}>
          <Text style={st.skipText} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{p.skip}</Text>
        </Pressable>
        <View style={[st.btns, p.rtl && { flexDirection: 'row-reverse', marginLeft: 0, marginRight: 'auto' }]}>
          {p.back && (
            <Pressable onPress={p.onBack} accessibilityRole="button" testID="guide-back" style={[st.btn, st.btnGhost]}>
              <Text style={st.btnGhostText} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{p.back}</Text>
            </Pressable>
          )}
          <Pressable onPress={p.onNext} accessibilityRole="button" testID="guide-next" style={[st.btn, st.btnMain]}>
            <Text style={st.btnMainText} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{p.next}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  dim: { position: 'absolute', backgroundColor: DIM },
  ring: { position: 'absolute', borderRadius: 14, borderWidth: 3, borderColor: c.gold },
  box: {
    position: 'absolute', backgroundColor: '#FFFFFF', borderRadius: 16, padding: 16,
    borderTopWidth: 4, borderTopColor: c.gold,
    ...Platform.select({
      web: { boxShadow: '0 10px 30px rgba(0,0,0,0.35)' } as any,
      default: { shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 12 },
    }),
  },
  count: { fontSize: 12, fontWeight: '700', color: c.darkGold, marginBottom: 4 },
  title: { fontSize: 17, fontWeight: '800', color: c.navy, marginBottom: 6 },
  body: { fontSize: 14.5, lineHeight: 21, color: '#33475B', marginBottom: 14 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 8, columnGap: 8 },
  skip: { paddingVertical: 8, paddingHorizontal: 2 },
  skipText: { fontSize: 14, fontWeight: '600', color: '#5C6B7A', textDecorationLine: 'underline' },
  btns: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginLeft: 'auto' },
  btn: { minHeight: 40, borderRadius: 20, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  btnGhost: { borderWidth: 1.5, borderColor: c.navy },
  btnGhostText: { fontSize: 14, fontWeight: '700', color: c.navy },
  btnMain: { backgroundColor: c.navy },
  btnMainText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
});
