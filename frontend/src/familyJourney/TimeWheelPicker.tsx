/**
 * Family Journey — phone-alarm style time picker (15 Dec 2026, Callistus).
 *
 * Tapping a time field opens a sheet with three scrolling wheels: hour
 * (1–12), minute (00–59) and AM / PM. The middle row is the chosen value.
 * Plain JS (ScrollView + snapping), so it looks and works the same on
 * Android, iPhone and the web app — no native date-picker module needed.
 *
 * 15 Dec 2026 (Callistus, 2nd round): the wheels sit in a liquid-glass card
 * in the MIDDLE of the screen (blurred page behind), the numbers turn like a
 * real drum (fade, shrink and tilt away from the middle row) and every number
 * that passes the middle gives a light haptic tick, like a phone alarm. On
 * the web the tick uses navigator.vibrate (Android Chrome only; iPhone Safari
 * has no web vibration).
 *
 * 3rd round (same day): vibration only, never a sound (selectionAsync is a
 * pure haptic); follows the phone's own 12/24-hour setting (24-hour phones
 * get an hour wheel 00–23 and no AM/PM wheel, and times show as "21:30");
 * clear glass instead of smoked (less tint, light blur).
 *
 * The journey keeps times as text (e.g. "7:30 PM"), exactly as before, so
 * the preview and in-progress screens need no change.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, Pressable, StyleSheet, Modal, ScrollView, Platform, Animated, Easing,
  type NativeSyntheticEvent, type NativeScrollEvent, type ScrollViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { getCalendars } from 'expo-localization';
import { glassSurface } from '../ui/glass';
import { GLASS_LITE } from '../ui/glassGate';
import { theme } from '../theme';
import { focusRingStyle } from '../a11yFocus';

const c = theme.colors;
const ITEM_H = 44;
const VISIBLE = 5; // rows shown; the middle one is selected
const PAD = ((VISIBLE - 1) / 2) * ITEM_H;
// 17 Dec 2026: these sizes are applied INLINE, never through StyleSheet.create.
// On phones appDensity.ts shrinks StyleSheet sizes to 82%, which made the rows
// 36 px tall while the scrolling and snapping still used 44 px: the hour,
// minute and AM/PM columns drifted out of the band on the APK.
const ROW_SIZE = { height: ITEM_H } as const;
export const BAND_SIZE = { top: PAD, height: ITEM_H } as const;

export type WheelTime = { hour: number; minute: number; pm: boolean };

const HOURS = Array.from({ length: 12 }, (_, i) => String(i + 1));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));
const AMPM = ['AM', 'PM'];
const HOURS_24 = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));

/** True when the phone is set to the 24-hour clock. Read from the phone's
 * own setting (expo-localization); falls back to the language's custom. */
export function phoneUses24h(): boolean {
  try {
    const v = getCalendars()?.[0]?.uses24hourClock;
    if (typeof v === 'boolean') return v;
  } catch { /* older build without the module */ }
  try {
    const hc = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle;
    if (hc) return hc === 'h23' || hc === 'h24';
  } catch { /* no Intl */ }
  return false;
}

const to24 = (t: WheelTime) => (t.hour % 12) + (t.pm ? 12 : 0);
const from24 = (h24: number, minute: number): WheelTime =>
  ({ hour: h24 % 12 === 0 ? 12 : h24 % 12, minute, pm: h24 >= 12 });

/** "7:30 PM", or "19:30" on a 24-hour phone. */
export function formatWheelTime(t: WheelTime, h24: boolean = phoneUses24h()): string {
  const mm = String(t.minute).padStart(2, '0');
  return h24 ? `${String(to24(t)).padStart(2, '0')}:${mm}` : `${t.hour}:${mm} ${t.pm ? 'PM' : 'AM'}`;
}

/** Reads "7:30 pm", "7 PM", "19:30", "7:30 pm today". Null when no time is in it. */
export function parseWheelTime(text: string | null | undefined): WheelTime | null {
  const s = (text ?? '').trim();
  if (!s) return null;
  const m = s.match(/(\d{1,2})(?:[:.](\d{2}))?\s*([ap])\.?\s*m?\b/i);
  if (m) {
    const h = Number(m[1]); const min = Number(m[2] ?? 0);
    if (h >= 1 && h <= 12 && min < 60) return { hour: h, minute: min, pm: m[3].toLowerCase() === 'p' };
  }
  const m24 = s.match(/\b(\d{1,2})[:.](\d{2})\b/);
  if (m24) {
    const h = Number(m24[1]); const min = Number(m24[2]);
    if (h < 24 && min < 60) return { hour: h % 12 === 0 ? 12 : h % 12, minute: min, pm: h >= 12 };
  }
  return null;
}

/** The current time, rounded up to the next 5 minutes, plus an offset. */
export function wheelTimeFromNow(addMinutes = 0, now: Date = new Date()): WheelTime {
  const d = new Date(now.getTime() + addMinutes * 60_000);
  let mins = d.getHours() * 60 + Math.ceil(d.getMinutes() / 5) * 5;
  mins = ((mins % 1440) + 1440) % 1440;
  const h24 = Math.floor(mins / 60);
  return { hour: h24 % 12 === 0 ? 12 : h24 % 12, minute: mins % 60, pm: h24 >= 12 };
}

/** Adds minutes to a wheel time (wraps past midnight). */
export function addToWheelTime(t: WheelTime, addMinutes: number): WheelTime {
  const h24 = (t.hour % 12) + (t.pm ? 12 : 0);
  const mins = (((h24 * 60 + t.minute + addMinutes) % 1440) + 1440) % 1440;
  const nh = Math.floor(mins / 60);
  return { hour: nh % 12 === 0 ? 12 : nh % 12, minute: mins % 60, pm: nh >= 12 };
}

/** One light "tuck" as a number passes the middle row. */
function tick() {
  if (Platform.OS === 'web') {
    try { (globalThis as any).navigator?.vibrate?.(6); } catch { /* not supported */ }
    return;
  }
  Haptics.selectionAsync().catch(() => {});
}

// ── One scrolling wheel ────────────────────────────────────────────────────
export function Wheel({ items, index, onChange, label, testID, width }: {
  items: string[]; index: number; onChange: (i: number) => void; label: string; testID: string; width: number;
}) {
  const ref = useRef<ScrollViewInstance>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastIndex = useRef(index);
  // Live scroll position, so the rows can turn smoothly like a drum.
  const [offset, setOffset] = useState(index * ITEM_H);

  // Put the wheel on the starting value once it is laid out.
  useEffect(() => {
    const t = setTimeout(() => ref.current?.scrollTo({ y: index * ITEM_H, animated: false }), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => { if (settleTimer.current) clearTimeout(settleTimer.current); }, []);

  const settle = useCallback((y: number) => {
    const i = Math.max(0, Math.min(items.length - 1, Math.round(y / ITEM_H)));
    ref.current?.scrollTo({ y: i * ITEM_H, animated: true });
    if (i !== lastIndex.current) { lastIndex.current = i; tick(); onChange(i); }
  }, [items.length, onChange]);

  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    setOffset(y);
    const i = Math.max(0, Math.min(items.length - 1, Math.round(y / ITEM_H)));
    if (i !== lastIndex.current) { lastIndex.current = i; tick(); onChange(i); }
    // The web has no "momentum ended" event: settle once scrolling stops.
    if (Platform.OS === 'web') {
      if (settleTimer.current) clearTimeout(settleTimer.current);
      settleTimer.current = setTimeout(() => settle(y), 140);
    }
  }, [items.length, onChange, settle]);

  const pick = (i: number) => {
    ref.current?.scrollTo({ y: i * ITEM_H, animated: true });
    if (i !== lastIndex.current) tick();
    lastIndex.current = i; onChange(i);
  };

  return (
    <View style={{ width, height: ITEM_H * VISIBLE }} accessibilityLabel={`${label}: ${items[index]}`}>
      <ScrollView
        ref={ref}
        testID={testID}
        showsVerticalScrollIndicator={false}
        snapToInterval={ITEM_H}
        decelerationRate="fast"
        scrollEventThrottle={16}
        onScroll={onScroll}
        onMomentumScrollEnd={(e) => settle(e.nativeEvent.contentOffset.y)}
        onScrollEndDrag={(e) => { if (Platform.OS !== 'web' && !e.nativeEvent.velocity?.y) settle(e.nativeEvent.contentOffset.y); }}
        contentContainerStyle={{ paddingVertical: PAD }}
        // Start on the chosen value from the very first frame (no jump).
        contentOffset={{ x: 0, y: index * ITEM_H }}
        // @ts-expect-error web-only: CSS scroll snapping for the wheel feel.
        style={Platform.OS === 'web' ? { scrollSnapType: 'y mandatory' } : undefined}
      >
        {items.map((it, i) => {
          // Distance from the middle row in rows (fractional while moving).
          const d = Math.min(3, Math.abs(i - offset / ITEM_H));
          const on = i === index;
          return (
            <Pressable
              key={it}
              onPress={() => pick(i)}
              testID={`${testID}-${it}`}
              accessibilityRole="button"
              accessibilityLabel={`${label} ${it}`}
              accessibilityState={{ selected: on }}
              // @ts-expect-error web-only snap point
              style={[styles.item, ROW_SIZE, Platform.OS === 'web' && { scrollSnapAlign: 'center' }]}
            >
              <Text
                style={[
                  styles.itemTxt,
                  on && styles.itemTxtOn,
                  {
                    opacity: Math.max(0.18, 1 - d * 0.36),
                    transform: [
                      { perspective: 400 },
                      { rotateX: `${Math.max(-60, Math.min(60, (i - offset / ITEM_H) * -22))}deg` },
                      { scale: 1 - d * 0.1 },
                    ],
                  },
                ]}
              >
                {it}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

// ── The pop-up sheet ───────────────────────────────────────────────────────
export function TimeWheelSheet({ visible, title, initial, onSet, onCancel, onClear }: {
  visible: boolean;
  title: string;
  initial: WheelTime;
  onSet: (t: WheelTime) => void;
  onCancel: () => void;
  /** Shows a "Clear" button (for optional times). */
  onClear?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [t, setT] = useState<WheelTime>(initial);
  const h24 = phoneUses24h();

  // One smooth move (16 Dec 2026, Callistus): the blur, the glass card and the
  // wheels all arrive together — fade + gentle rise and grow — and leave the
  // same way. The wheels are drawn (already on the right numbers) before the
  // card becomes visible, so nothing pops in late.
  const [mounted, setMounted] = useState(visible);
  const a = useRef(new Animated.Value(0)).current;
  const nativeDriver = Platform.OS !== 'web';
  useEffect(() => {
    if (visible) {
      setT(initial);
      setMounted(true);
      a.setValue(0);
      Animated.timing(a, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: nativeDriver }).start();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  useEffect(() => { if (!visible && mounted) setMounted(false); }, [visible, mounted]);
  const leave = useCallback((then: () => void) => {
    Animated.timing(a, { toValue: 0, duration: 170, easing: Easing.in(Easing.cubic), useNativeDriver: nativeDriver })
      .start(() => then());
  }, [a, nativeDriver]);
  const cancel = () => leave(onCancel);
  const cardAnim = {
    opacity: a,
    transform: [
      { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
      { scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) },
    ],
  };

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={cancel}>
      <View style={styles.backdropWrap}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: a }]}>
          {!GLASS_LITE && <BlurView intensity={12} tint="light" style={StyleSheet.absoluteFill} />}
          <View style={[StyleSheet.absoluteFill, styles.backdropTint]} />
        </Animated.View>
        <Pressable style={StyleSheet.absoluteFill} onPress={cancel} accessibilityLabel="Close time picker" />
        <Animated.View style={[styles.card, GLASS_LITE ? glassSurface() : styles.clearGlass, { marginBottom: insets.bottom }, cardAnim]} testID="fj-time-sheet">
          {/* Liquid-glass sheen across the top of the card. */}
          {!GLASS_LITE && <View pointerEvents="none" style={styles.sheen} />}
          <View style={styles.headRow}>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.preview} testID="fj-time-preview">{formatWheelTime(t)}</Text>
          </View>

          {mounted && (
            <View style={styles.wheels}>
              <View pointerEvents="none" style={[styles.band, BAND_SIZE, !GLASS_LITE && styles.bandGlass]} />
              {h24 ? (
                <Wheel label="Hour" testID="fj-wheel-hour" width={80} items={HOURS_24} index={to24(t)}
                  onChange={(i) => setT(p => from24(i, p.minute))} />
              ) : (
                <Wheel label="Hour" testID="fj-wheel-hour" width={70} items={HOURS} index={t.hour - 1}
                  onChange={(i) => setT(p => ({ ...p, hour: i + 1 }))} />
              )}
              <Text style={styles.colon}>:</Text>
              <Wheel label="Minute" testID="fj-wheel-minute" width={h24 ? 80 : 70} items={MINUTES} index={t.minute}
                onChange={(i) => setT(p => ({ ...p, minute: i }))} />
              {!h24 && (
                <Wheel label="AM or PM" testID="fj-wheel-ampm" width={70} items={AMPM} index={t.pm ? 1 : 0}
                  onChange={(i) => setT(p => ({ ...p, pm: i === 1 }))} />
              )}
            </View>
          )}

          <Pressable
            style={(s) => [styles.setBtn, focusRingStyle(s)]}
            onPress={() => { const v = t; leave(() => onSet(v)); }}
            testID="fj-time-set"
            accessibilityRole="button"
            accessibilityLabel={`Set ${formatWheelTime(t)}`}
          >
            <Text style={styles.setTxt}>Set {formatWheelTime(t)}</Text>
          </Pressable>
          <View style={styles.footRow}>
            {onClear ? (
              <Pressable onPress={() => onClear && leave(onClear)} style={(s) => [styles.ghost, focusRingStyle(s)]} testID="fj-time-clear" accessibilityRole="button" accessibilityLabel="Clear this time">
                <Text style={styles.ghostTxt}>Clear</Text>
              </Pressable>
            ) : <View />}
            <Pressable onPress={cancel} style={(s) => [styles.ghost, focusRingStyle(s)]} testID="fj-time-cancel" accessibilityRole="button" accessibilityLabel="Cancel">
              <Text style={styles.ghostTxt}>Cancel</Text>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

// ── Length of time (17 Dec 2026, Head Out custom check-in) ─────────────────
const DUR_HOURS = Array.from({ length: 13 }, (_, i) => String(i)); // 0–12 h
const DUR_MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0')); // 00–55

/** "1 h 45 min", "2 h", "45 min". */
export function formatDuration(mins: number): string {
  const h = Math.floor(mins / 60); const m = mins % 60;
  if (h && m) return `${h} h ${m} min`;
  if (h) return `${h} h`;
  return `${m} min`;
}

/** Snaps any length to the wheels: 5-minute steps, min..12 h. */
export function clampDuration(mins: number, min = 10): number {
  const five = Math.round((Number.isFinite(mins) ? mins : min) / 5) * 5;
  return Math.max(min, Math.min(12 * 60 + 55, five));
}

/** Same glass card and wheels as the clock picker, for a length of time
 * (hours 0–12, minutes in 5-minute steps). Never goes below `minMinutes`. */
export function DurationWheelSheet({ visible, title, initialMinutes, minMinutes = 10, onSet, onCancel, testID = 'dur' }: {
  visible: boolean;
  title: string;
  initialMinutes: number;
  minMinutes?: number;
  onSet: (mins: number) => void;
  onCancel: () => void;
  testID?: string;
}) {
  const insets = useSafeAreaInsets();
  const [mins, setMins] = useState(() => clampDuration(initialMinutes, minMinutes));
  const [mounted, setMounted] = useState(visible);
  const a = useRef(new Animated.Value(0)).current;
  const nativeDriver = Platform.OS !== 'web';
  useEffect(() => {
    if (visible) {
      setMins(clampDuration(initialMinutes, minMinutes));
      setMounted(true);
      a.setValue(0);
      Animated.timing(a, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: nativeDriver }).start();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  useEffect(() => { if (!visible && mounted) setMounted(false); }, [visible, mounted]);
  const leave = useCallback((then: () => void) => {
    Animated.timing(a, { toValue: 0, duration: 170, easing: Easing.in(Easing.cubic), useNativeDriver: nativeDriver })
      .start(() => then());
  }, [a, nativeDriver]);
  const cancel = () => leave(onCancel);
  const cardAnim = {
    opacity: a,
    transform: [
      { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
      { scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) },
    ],
  };
  const h = Math.floor(mins / 60); const m = mins % 60;
  const tooShort = mins < minMinutes;
  const shown = formatDuration(mins);

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={cancel}>
      <View style={styles.backdropWrap}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: a }]}>
          {!GLASS_LITE && <BlurView intensity={12} tint="light" style={StyleSheet.absoluteFill} />}
          <View style={[StyleSheet.absoluteFill, styles.backdropTint]} />
        </Animated.View>
        <Pressable style={StyleSheet.absoluteFill} onPress={cancel} accessibilityLabel="Close time picker" />
        <Animated.View style={[styles.card, GLASS_LITE ? glassSurface() : styles.clearGlass, { marginBottom: insets.bottom }, cardAnim]} testID={`${testID}-sheet`}>
          {!GLASS_LITE && <View pointerEvents="none" style={styles.sheen} />}
          <View style={styles.headRow}>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.preview} testID={`${testID}-preview`}>{shown}</Text>
          </View>
          {mounted && (
            <View style={styles.wheels}>
              <View pointerEvents="none" style={[styles.band, BAND_SIZE, !GLASS_LITE && styles.bandGlass]} />
              <Wheel label="Hours" testID={`${testID}-wheel-hours`} width={70} items={DUR_HOURS} index={h}
                onChange={(i) => setMins(p => i * 60 + (p % 60))} />
              <Text style={styles.unit}>h</Text>
              <Wheel label="Minutes" testID={`${testID}-wheel-minutes`} width={70} items={DUR_MINUTES} index={Math.round(m / 5)}
                onChange={(i) => setMins(p => Math.floor(p / 60) * 60 + i * 5)} />
              <Text style={styles.unit}>min</Text>
            </View>
          )}
          {tooShort && <Text style={styles.hint} testID={`${testID}-too-short`}>At least {formatDuration(minMinutes)}.</Text>}
          <Pressable
            style={(s) => [styles.setBtn, tooShort && { opacity: 0.45 }, focusRingStyle(s)]}
            disabled={tooShort}
            onPress={() => { const v = mins; leave(() => onSet(v)); }}
            testID={`${testID}-set`}
            accessibilityRole="button"
            accessibilityState={{ disabled: tooShort }}
            accessibilityLabel={`Set ${shown}`}
          >
            <Text style={styles.setTxt}>Set {shown}</Text>
          </Pressable>
          <View style={styles.footRow}>
            <View />
            <Pressable onPress={cancel} style={(s) => [styles.ghost, focusRingStyle(s)]} testID={`${testID}-cancel`} accessibilityRole="button" accessibilityLabel="Cancel">
              <Text style={styles.ghostTxt}>Cancel</Text>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

// ── The field that opens it ────────────────────────────────────────────────
export function TimeField({ label, value, placeholder, onChange, defaultTime, optional, testID, variant = 'field' }: {
  label: string;
  /** 'pill' = the glass time pill used on the journey timeline (option B). */
  variant?: 'field' | 'pill';
  value: string;
  placeholder: string;
  onChange: (text: string) => void;
  /** Where the wheels start when the field is empty. */
  defaultTime: () => WheelTime;
  optional?: boolean;
  testID: string;
}) {
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState<WheelTime>(() => parseWheelTime(value) ?? defaultTime());
  // Shown in the phone's own 12/24-hour style, whatever style it was saved in.
  const parsed = parseWheelTime(value);
  const shown = parsed ? formatWheelTime(parsed) : value.trim();

  const openSheet = () => { setStart(parseWheelTime(value) ?? defaultTime()); setOpen(true); };

  return (
    <>
      {variant === 'pill' ? (
        <Pressable
          testID={testID}
          onPress={openSheet}
          style={(s) => [styles.pill, !shown && styles.pillAdd, focusRingStyle(s)]}
          accessibilityRole="button"
          accessibilityLabel={shown ? `${label}: ${shown}. Change time` : `${label}. Set time`}
        >
          <Text style={shown ? styles.pillTxt : styles.pillAddTxt} numberOfLines={1}>{shown || placeholder}</Text>
        </Pressable>
      ) : (
        <Pressable
          testID={testID}
          onPress={openSheet}
          style={(s) => [styles.field, focusRingStyle(s)]}
          accessibilityRole="button"
          accessibilityLabel={shown ? `${label}: ${shown}. Change time` : `${label}. Set time`}
        >
          <Ionicons name="time-outline" size={18} color={shown ? c.navy : c.muted} />
          <Text style={[styles.fieldTxt, !shown && styles.fieldPlaceholder]} numberOfLines={1}>{shown || placeholder}</Text>
          <Ionicons name="chevron-down" size={16} color={c.muted} />
        </Pressable>
      )}
      <TimeWheelSheet
        visible={open}
        title={label}
        initial={start}
        onSet={(t) => { onChange(formatWheelTime(t)); setOpen(false); }}
        onCancel={() => setOpen(false)}
        onClear={optional && shown ? () => { onChange(''); setOpen(false); } : undefined}
      />
    </>
  );
}

/** The glass card, band and buttons, shared with the language wheel. */
export const wheelStyles = StyleSheet.create({
  backdropWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 22 },
  backdropTint: { backgroundColor: GLASS_LITE ? 'rgba(14,39,64,0.45)' : 'rgba(14,39,64,0.06)' },
  card: {
    width: '100%', maxWidth: 360, borderRadius: 28, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 10,
    gap: 14, overflow: 'hidden',
  },
  // Clear glass (3rd round): mostly see-through, light blur, bright edges.
  clearGlass: {
    backgroundColor: 'rgba(255,255,255,0.20)',
    borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.95)',
    ...Platform.select({
      web: {
        backdropFilter: 'blur(7px) saturate(170%) brightness(1.06)',
        WebkitBackdropFilter: 'blur(7px) saturate(170%) brightness(1.06)',
        boxShadow: '0 18px 40px rgba(11,29,58,0.16), inset 0 1px 0 rgba(255,255,255,1), inset 0 -1px 0 rgba(255,255,255,0.5)',
      } as any,
      default: { shadowColor: '#0B1D3A', shadowOpacity: 0.16, shadowRadius: 20, shadowOffset: { width: 0, height: 10 }, elevation: 6 },
    }),
  },
  sheen: {
    position: 'absolute', left: 0, right: 0, top: 0, height: 120,
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    ...Platform.select({
      web: { backgroundImage: 'linear-gradient(rgba(255,255,255,0.30), rgba(255,255,255,0))' } as any,
      default: { backgroundColor: 'rgba(255,255,255,0.18)', height: 56 },
    }),
  },
  headRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  title: { fontFamily: theme.fonts.displayBold, fontSize: 17, color: c.ink },
  preview: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: c.darkGold },
  wheels: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, position: 'relative' },
  band: {
    position: 'absolute', left: 4, right: 4,
    borderRadius: 14, backgroundColor: '#F3EBDD',
  },
  // Clear glass strip for the chosen row.
  bandGlass: {
    backgroundColor: 'rgba(255,255,255,0.32)', borderWidth: 1, borderColor: 'rgba(255,255,255,1)',
    ...Platform.select({
      web: { boxShadow: '0 4px 14px rgba(11,29,58,0.10), inset 0 1px 0 rgba(255,255,255,1)' } as any,
      default: { shadowColor: '#0B1D3A', shadowOpacity: 0.1, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
    }),
  },
  colon: { fontFamily: theme.fonts.displayBold, fontSize: 24, color: c.ink, marginTop: -4 },
  unit: { fontFamily: theme.fonts.bodySemiBold, fontSize: 15, color: c.muted },
  hint: { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted, textAlign: 'center' },
  item: { alignItems: 'center', justifyContent: 'center' },
  itemTxt: { fontFamily: theme.fonts.bodySemiBold, fontSize: 20, color: c.ink },
  itemTxtOn: { fontFamily: theme.fonts.displayBold, fontSize: 24, color: c.navy },
  setBtn: { backgroundColor: c.navy, borderRadius: 14, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  setTxt: { color: '#fff', fontFamily: theme.fonts.bodyBold, fontSize: 15 },
  footRow: { flexDirection: 'row', justifyContent: 'space-between' },
  ghost: { minHeight: 44, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  ghostTxt: { color: c.muted, fontFamily: theme.fonts.bodySemiBold, fontSize: 14 },
  field: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48,
    backgroundColor: c.paper, borderRadius: theme.radius.sm, borderWidth: 1, borderColor: c.border, paddingHorizontal: 12,
  },
  pill: {
    minHeight: 40, paddingHorizontal: 14, borderRadius: 20, justifyContent: 'center',
    backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: '#FFFFFF',
    ...Platform.select({
      web: { backgroundImage: 'linear-gradient(160deg,#FFFFFF,#F3EBDD)', boxShadow: '0 4px 12px rgba(11,29,58,0.12), inset 0 1px 0 #FFFFFF' } as any,
      default: { backgroundColor: '#FBF6EC', shadowColor: '#0B1D3A', shadowOpacity: 0.12, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 2 },
    }),
  },
  pillAdd: {
    backgroundColor: c.background, borderStyle: 'dashed', borderColor: c.borderStrong,
    ...Platform.select({ web: { backgroundImage: 'none', boxShadow: 'none' } as any, default: { shadowOpacity: 0, elevation: 0 } }),
  },
  pillTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: c.navy },
  pillAddTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: c.darkGold },
  fieldTxt: { flex: 1, fontFamily: theme.fonts.bodySemiBold, fontSize: 15, color: c.ink },
  fieldPlaceholder: { fontFamily: theme.fonts.body, fontSize: 14, color: c.muted },
});
const styles = wheelStyles;
