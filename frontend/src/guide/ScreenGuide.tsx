/**
 * Screen guide (coach marks): the first time a screen opens after install,
 * the screen dims, one part is ringed in gold and a small box explains it.
 * Text follows the language the person picked (src/guide/guideStrings.ts,
 * src/guide/guideExtra.ts). Owner, 20 Dec 2026.
 *
 * Usage on a screen:
 *   <View ref={guideRef('home.mic')}>...</View>
 *   <ScreenGuide screen="home" steps={[{ target: 'home.mic', key: 'h2' }]} />
 *
 * - Steps whose part is not on screen (hidden, not built for this person)
 *   are left out and the count adjusts.
 * - Waits while the language picker, the Shield PIN or a permission card is open.
 * - Skip tour = no guide on any screen again. Done or the phone's Back
 *   button = this screen is done.
 * - `inline` draws inside the parent (for parts inside a pop-up Modal).
 *
 * Batch A + B (owner, 20 Dec 2026 evening): progress dots, the ring glides
 * between parts (instant with Reduce motion), a pointer joins the box to the
 * part, a small DHARA mark, an optional "Try it" action on the last box,
 * a speaker button (and "Read the guide aloud" in Settings), screen-reader
 * focus moves to the box, and a long box scrolls inside itself instead of
 * covering the part it explains.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, Easing, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View,
  findNodeHandle, useWindowDimensions,
} from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from 'expo-router';
import { useAuth } from '@/src/auth';
import { theme } from '@/src/theme';
import { FONT_SCALE_CAP } from '@/src/ui/sizeClass';
import { useScreenSpeech } from '@/src/hooks/useScreenSpeech';
import { guideLang, type GuideBoxKey } from './guideStrings';
import { guideExtra, type GuideExtra } from './guideExtra';
import { getGuideSpeak, guideBlocked, guideShouldShow, markGuideSeen, measureGuideTarget, turnGuideOff, type Rect } from './guideRegistry';

const c = theme.colors;
const PAD = 6;
const GAP = 12; // between the ring and the box (the pointer sits in it)
const DIM = 'rgba(4, 18, 36, 0.72)';
const MOVE_MS = 260;

/** `body` swaps the box text for a merged line from guideExtra (Batch A). */
/** `join` adds a second box's text to this one (Batch C: Head Out who + how long in one box). */
export type GuideStep = { target: string; key: GuideBoxKey; body?: keyof GuideExtra; join?: GuideBoxKey };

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
  /** Last box shows "Try it" (and "Later" instead of Done). Called after the guide closes. */
  onTryIt?: () => void;
};

/** For a screen's ScrollView: `ref`, `onScroll`, and what to pass to ScreenGuide. */
export function useGuideScroll() {
  const ref = useRef<ScrollViewInstance>(null);
  const y = useRef(0);
  const onScroll = useCallback((e: { nativeEvent: { contentOffset: { y: number } } }) => { y.current = e.nativeEvent.contentOffset.y; }, []);
  return { ref, y, onScroll };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The ring's box on screen (padded, kept inside the window). */
function ringBox(rect: Rect, winW: number, winH: number): Rect {
  const x = Math.max(0, rect.x - PAD);
  const y = Math.max(0, rect.y - PAD);
  return { x, y, w: Math.min(winW - x, rect.w + PAD * 2), h: Math.min(winH - y, rect.h + PAD * 2) };
}

function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled?.().then((v) => { if (alive) setReduce(!!v); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (v: boolean) => setReduce(!!v));
    return () => { alive = false; sub?.remove?.(); };
  }, []);
  return reduce;
}

export function ScreenGuide({ screen, steps, ready = true, scrollRef, scrollYRef, inline, onClose, onTryIt }: Props) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const focused = useIsFocused();
  const { language } = useAuth();
  const L = guideLang(language?.code);
  const X = guideExtra(language?.code);
  const { width: winW, height: winH } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const speech = useScreenSpeech();
  const speechRef = useRef(speech);
  speechRef.current = speech;

  const [list, setList] = useState<GuideStep[] | null>(null);
  const [index, setIndex] = useState(0);
  // 21 Dec (Callistus): Skip asks "just this screen or all tips?" inside the same box.
  const [askSkip, setAskSkip] = useState(false);
  useEffect(() => { setAskSkip(false); }, [index, list]);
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
    if ((!focused || !ready) && list) { speechRef.current.stop(); setList(null); setRect(null); }
  }, [focused, ready, list]);

  // Point at the current part (scroll it into view first when needed).
  const place = useCallback(async (step: GuideStep) => {
    let r = await measureGuideTarget(step.target);
    if (!r) return null;
    const top = winH * 0.16;
    const bottom = winH * 0.84;
    if (scrollRef?.current && (r.y < top || r.y + r.h > bottom)) {
      const cur = scrollYRef?.current ?? 0;
      const to = Math.max(0, cur + r.y - winH * 0.3);
      scrollRef.current.scrollTo({ y: to, animated: !reduceMotion });
      if (scrollYRef) scrollYRef.current = to;
      await wait(reduceMotion ? 120 : 380);
      r = await measureGuideTarget(step.target);
    }
    if (alive.current) setRect(r);
    return r;
  }, [winH, scrollRef, scrollYRef, reduceMotion]);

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

  const step = list?.[index];
  const box = step ? L.boxes[step.key] : null;
  const bodyText = step && box ? `${step.body ? X[step.body] : box.body}${step.join ? ` ${L.boxes[step.join].body}` : ''}` : '';

  // "Read the guide aloud" switched on: each box speaks by itself.
  useEffect(() => {
    if (!list || !rect || !box) return;
    let off = false;
    getGuideSpeak().then((on) => {
      if (off || !on) return;
      speechRef.current.stop();
      void speechRef.current.listen(`${box.title}. ${bodyText}`, 'fixed_screen');
    });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, index, !!rect]);

  const finish = (skipAll: boolean, then?: () => void) => {
    speechRef.current.stop();
    markGuideSeen(screen);
    if (skipAll) turnGuideOff();
    setList(null);
    setRect(null);
    onCloseRef.current?.();
    then?.();
  };

  if (!list || !focused || !ready) return null;
  const last = index === list.length - 1;
  const count = L.ui.of.replace('{n}', String(index + 1)).replace('{t}', String(list.length));
  const ring = rect ? ringBox(rect, winW, winH) : null;

  const body = (
    <View style={StyleSheet.absoluteFill} testID={`guide-${screen}`} accessibilityViewIsModal>
      {ring ? <Spotlight ring={ring} winW={winW} winH={winH} reduceMotion={reduceMotion} /> : <View style={[StyleSheet.absoluteFill, { backgroundColor: DIM }]} />}
      {ring && box && step && (
        <GuideBox
          key={`${index}`}
          ring={ring}
          winW={winW}
          winH={winH}
          rtl={L.rtl}
          reduceMotion={reduceMotion}
          title={box.title}
          body={bodyText}
          n={index + 1}
          t={list.length}
          countLabel={`${X.guide}, ${count}`}
          skip={L.ui.skip}
          back={index > 0 ? L.ui.back : null}
          next={last ? (onTryIt ? X.later : L.ui.done) : L.ui.next}
          tryIt={last && onTryIt ? X.tryIt : null}
          speakLabel={speech.speaking ? X.stop : X.listen}
          speaking={speech.speaking}
          speakFailed={!!speech.error}
          onSpeak={() => { void speech.listen(`${box.title}. ${bodyText}`, 'fixed_screen'); }}
          onSkip={() => { speech.stop(); setAskSkip(true); }}
          askSkip={askSkip}
          skipQ={X.skipQ}
          skipThis={X.skipThis}
          skipAll={X.skipAll}
          skipNote={X.skipNote.replace('{tour}', X.tourTitle)}
          keepGoing={L.ui.back}
          onSkipThis={() => finish(false)}
          onSkipAll={() => finish(true)}
          onSkipCancel={() => setAskSkip(false)}
          onBack={() => { speech.stop(); setIndex(Math.max(0, index - 1)); }}
          onNext={() => { if (last) finish(false); else { speech.stop(); setIndex(index + 1); } }}
          onTryIt={() => finish(false, onTryIt)}
        />
      )}
    </View>
  );

  if (inline) {
    return <View style={[StyleSheet.absoluteFill, { zIndex: 1000, elevation: 1000 }]}>{body}</View>;
  }
  return (
    <Modal transparent visible animationType="fade" statusBarTranslucent onRequestClose={() => (askSkip ? setAskSkip(false) : finish(false))}>
      {body}
    </Modal>
  );
}

/** Dims everything except the part, which gets a gold ring that glides between parts. */
function Spotlight({ ring, winW, winH, reduceMotion }: { ring: Rect; winW: number; winH: number; reduceMotion: boolean }) {
  const ax = useRef(new Animated.Value(ring.x)).current;
  const ay = useRef(new Animated.Value(ring.y)).current;
  const aw = useRef(new Animated.Value(ring.w)).current;
  const ah = useRef(new Animated.Value(ring.h)).current;
  useEffect(() => {
    const to = { x: ring.x, y: ring.y, w: ring.w, h: ring.h };
    if (reduceMotion) { ax.setValue(to.x); ay.setValue(to.y); aw.setValue(to.w); ah.setValue(to.h); return; }
    const anim = Animated.parallel(
      ([[ax, to.x], [ay, to.y], [aw, to.w], [ah, to.h]] as const).map(([v, n]) =>
        Animated.timing(v, { toValue: n, duration: MOVE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: false })),
    );
    anim.start();
    return () => anim.stop();
  }, [ring.x, ring.y, ring.w, ring.h, reduceMotion, ax, ay, aw, ah]);
  const nonNeg = (v: Animated.AnimatedSubtraction) =>
    v.interpolate({ inputRange: [0, 100000], outputRange: [0, 100000], extrapolateLeft: 'clamp' });
  const yh = Animated.add(ay, ah);
  const xw = Animated.add(ax, aw);
  // Taps on the dim area do nothing (only the box's buttons move the tour).
  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={[st.dim, { left: 0, top: 0, width: winW, height: ay }]} />
      <Animated.View style={[st.dim, { left: 0, top: yh, width: winW, height: nonNeg(Animated.subtract(winH, yh)) }]} />
      <Animated.View style={[st.dim, { left: 0, top: ay, width: ax, height: ah }]} />
      <Animated.View style={[st.dim, { left: xw, top: ay, width: nonNeg(Animated.subtract(winW, xw)), height: ah }]} />
      <Animated.View pointerEvents="none" style={[st.ring, { left: ax, top: ay, width: aw, height: ah }]} />
      {/* Blocks taps on the part itself so the tour stays in control. */}
      <Animated.View style={{ position: 'absolute', left: ax, top: ay, width: aw, height: ah }} />
    </View>
  );
}

function GuideBox(p: {
  ring: Rect; winW: number; winH: number; rtl: boolean; reduceMotion: boolean;
  title: string; body: string; n: number; t: number; countLabel: string;
  skip: string; back: string | null; next: string; tryIt: string | null;
  speakLabel: string; speaking: boolean; speakFailed: boolean;
  onSpeak: () => void; onSkip: () => void; onBack: () => void; onNext: () => void; onTryIt: () => void;
  askSkip: boolean; skipQ: string; skipThis: string; skipAll: string; skipNote: string; keepGoing: string;
  onSkipThis: () => void; onSkipAll: () => void; onSkipCancel: () => void;
}) {
  const width = Math.min(360, p.winW - 32);
  const left = Math.min(Math.max(16, p.ring.x + p.ring.w / 2 - width / 2), p.winW - width - 16);
  const below = p.ring.y + p.ring.h / 2 < p.winH / 2;
  // Room between the ring and the screen edge: the box never covers the part;
  // a long text (big phone font) scrolls inside the box instead.
  const room = below ? p.winH - (p.ring.y + p.ring.h + GAP) - 16 : p.ring.y - GAP - 16;
  const maxHeight = Math.max(240, room);
  const pos = below
    ? { top: Math.min(p.ring.y + p.ring.h + GAP, p.winH - maxHeight - 16) }
    : { bottom: Math.min(p.winH - p.ring.y + GAP, p.winH - maxHeight - 16) };
  const pointerX = Math.min(Math.max(p.ring.x + p.ring.w / 2 - left, 22), width - 22);
  const dir = p.rtl ? ({ writingDirection: 'rtl', textAlign: 'right' } as const) : null;

  const fade = useRef(new Animated.Value(p.reduceMotion ? 1 : 0)).current;
  useEffect(() => {
    if (p.reduceMotion) { fade.setValue(1); return; }
    Animated.timing(fade, { toValue: 1, duration: 200, delay: 90, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [fade, p.reduceMotion]);

  // Screen readers: move focus to the box as it opens (title is read first).
  const titleRef = useRef<any>(null);
  const nextRef = useRef<any>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      if (Platform.OS === 'web') { (nextRef.current as any)?.focus?.({ preventScroll: true }); return; }
      const node = titleRef.current ? findNodeHandle(titleRef.current) : null;
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, 350);
    return () => clearTimeout(t);
  }, []);

  return (
    <Animated.View style={[st.box, { width, left, maxHeight, opacity: fade }, pos]} testID="guide-box">
      <View pointerEvents="none" style={[below ? st.pointerUp : st.pointerDown, { left: pointerX - 9 }]} />
      <View style={[st.headRow, p.rtl && { flexDirection: 'row-reverse' }]}>
        <View style={st.mark} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Text style={st.markText} maxFontSizeMultiplier={1}>D</Text>
        </View>
        <View style={[st.dots, p.rtl && { flexDirection: 'row-reverse' }]} testID="guide-dots" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {Array.from({ length: p.t }, (_, i) => (
            <View key={i} style={[st.dot, i + 1 === p.n && st.dotNow, i + 1 < p.n && st.dotDone]} />
          ))}
        </View>
        <Pressable
          onPress={p.onSpeak}
          hitSlop={10}
          disabled={p.speakFailed && !p.speaking}
          accessibilityRole="button"
          accessibilityLabel={p.speakLabel}
          testID="guide-speak"
          style={[st.speak, p.rtl ? { marginRight: 'auto', marginLeft: 0 } : null, p.speaking && st.speakOn, p.speakFailed && !p.speaking && { opacity: 0.4 }]}
        >
          <Ionicons name={p.speaking ? 'stop' : 'volume-high'} size={16} color={p.speaking ? '#FFFFFF' : c.darkGold} />
        </Pressable>
      </View>
      {p.askSkip ? (
        <View testID="guide-skip-ask">
          <Text style={[st.title, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body} accessibilityRole="header">{p.skipQ}</Text>
          <Pressable onPress={p.onSkipThis} accessibilityRole="button" testID="guide-skip-this" style={[st.btn, st.btnGhost, st.skipChoice]}>
            <Text style={st.btnGhostText} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{p.skipThis}</Text>
          </Pressable>
          <Pressable onPress={p.onSkipAll} accessibilityRole="button" testID="guide-skip-all" style={[st.btn, st.btnMain, st.skipChoice]}>
            <Text style={st.btnMainText} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{p.skipAll}</Text>
          </Pressable>
          <Text style={[st.skipNote, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>{p.skipNote}</Text>
          <Pressable onPress={p.onSkipCancel} hitSlop={8} accessibilityRole="button" testID="guide-skip-cancel" style={[st.skip, { alignSelf: p.rtl ? 'flex-end' : 'flex-start' }]}>
            <Text style={st.skipText} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{p.keepGoing}</Text>
          </Pressable>
        </View>
      ) : (<>
      <ScrollView style={st.scroll} contentContainerStyle={{ paddingBottom: 2 }} bounces={false} showsVerticalScrollIndicator>
          <Text
            ref={titleRef}
            style={[st.title, dir]}
            maxFontSizeMultiplier={FONT_SCALE_CAP.body}
            accessibilityRole="header"
            accessibilityLabel={`${p.countLabel}. ${p.title}`}
          >{p.title}</Text>
          <Text style={[st.body, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>{p.body}</Text>
        </ScrollView>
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
            <Pressable ref={nextRef} onPress={p.onNext} accessibilityRole="button" testID="guide-next" style={[st.btn, p.tryIt ? st.btnGhost : st.btnMain]}>
              <Text style={p.tryIt ? st.btnGhostText : st.btnMainText} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{p.next}</Text>
            </Pressable>
            {p.tryIt && (
              <Pressable onPress={p.onTryIt} accessibilityRole="button" testID="guide-try" style={[st.btn, st.btnGold]}>
                <Text style={st.btnGoldText} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{p.tryIt}</Text>
              </Pressable>
            )}
          </View>
        </View>
      </>)}
    </Animated.View>
  );
}

const st = StyleSheet.create({
  dim: { position: 'absolute', backgroundColor: DIM },
  ring: { position: 'absolute', borderRadius: 14, borderWidth: 3, borderColor: c.gold },
  box: {
    position: 'absolute', backgroundColor: '#FFFFFF', borderRadius: 16, padding: 16, paddingTop: 12,
    borderTopWidth: 4, borderTopColor: c.gold,
    ...Platform.select({
      web: { boxShadow: '0 10px 30px rgba(0,0,0,0.35)' } as any,
      default: { shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 12 },
    }),
  },
  // Small triangle on the box edge, pointing at the ringed part.
  pointerUp: {
    position: 'absolute', top: -13, width: 0, height: 0,
    borderLeftWidth: 9, borderRightWidth: 9, borderBottomWidth: 9,
    borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: c.gold,
  },
  pointerDown: {
    position: 'absolute', bottom: -9, width: 0, height: 0,
    borderLeftWidth: 9, borderRightWidth: 9, borderTopWidth: 9,
    borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: '#FFFFFF',
  },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  mark: { width: 18, height: 18, borderRadius: 5, backgroundColor: c.navy, alignItems: 'center', justifyContent: 'center' },
  markText: { color: c.gold, fontSize: 10, fontWeight: '900' },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dot: { width: 7, height: 7, borderRadius: 4, borderWidth: 1.5, borderColor: '#C9D2DC', backgroundColor: '#FFFFFF' },
  dotDone: { backgroundColor: c.gold, borderColor: c.gold },
  dotNow: { width: 18, backgroundColor: c.gold, borderColor: c.gold },
  speak: {
    marginLeft: 'auto', width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#FFF4D6', borderWidth: 1, borderColor: c.gold,
  },
  speakOn: { backgroundColor: c.navy, borderColor: c.navy },
  scroll: { flexGrow: 0, flexShrink: 1, minHeight: 64 },
  title: { fontSize: 17, fontWeight: '800', color: c.navy, marginBottom: 6 },
  body: { fontSize: 14.5, lineHeight: 21, color: '#33475B', marginBottom: 14 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 8, columnGap: 8 },
  skip: { paddingVertical: 8, paddingHorizontal: 2 },
  skipChoice: { marginTop: 10, alignSelf: 'stretch' },
  skipNote: { fontSize: 13, lineHeight: 18, color: '#5C6B7A', marginTop: 10 },
  skipText: { fontSize: 14, fontWeight: '600', color: '#5C6B7A', textDecorationLine: 'underline' },
  btns: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginLeft: 'auto', justifyContent: 'flex-end', maxWidth: '100%', flexShrink: 1 },
  btn: { minHeight: 40, borderRadius: 20, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  btnGhost: { borderWidth: 1.5, borderColor: c.navy },
  btnGhostText: { fontSize: 14, fontWeight: '700', color: c.navy },
  btnMain: { backgroundColor: c.navy },
  btnMainText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
  btnGold: { backgroundColor: c.gold },
  btnGoldText: { fontSize: 14, fontWeight: '800', color: c.navy },
});
