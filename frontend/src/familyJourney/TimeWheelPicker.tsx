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
 * The journey keeps times as text (e.g. "7:30 PM"), exactly as before, so
 * the preview and in-progress screens need no change.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, Pressable, StyleSheet, Modal, ScrollView, Platform,
  type NativeSyntheticEvent, type NativeScrollEvent, type ScrollViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { glassSurface } from '../ui/glass';
import { GLASS_LITE } from '../ui/glassGate';
import { theme } from '../theme';
import { focusRingStyle } from '../a11yFocus';

const c = theme.colors;
const ITEM_H = 44;
const VISIBLE = 5; // rows shown; the middle one is selected
const PAD = ((VISIBLE - 1) / 2) * ITEM_H;

export type WheelTime = { hour: number; minute: number; pm: boolean };

const HOURS = Array.from({ length: 12 }, (_, i) => String(i + 1));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));
const AMPM = ['AM', 'PM'];

/** "7:30 PM" */
export function formatWheelTime(t: WheelTime): string {
  return `${t.hour}:${String(t.minute).padStart(2, '0')} ${t.pm ? 'PM' : 'AM'}`;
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
function Wheel({ items, index, onChange, label, testID, width }: {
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
              style={[styles.item, Platform.OS === 'web' && { scrollSnapAlign: 'center' }]}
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
  useEffect(() => { if (visible) setT(initial); }, [visible, initial]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdropWrap}>
        {/* The page behind goes soft and blurred, so the card floats. */}
        {!GLASS_LITE && <BlurView intensity={28} tint="light" style={StyleSheet.absoluteFill} />}
        <Pressable style={[StyleSheet.absoluteFill, styles.backdropTint]} onPress={onCancel} accessibilityLabel="Close time picker" />
        <View style={[styles.card, glassSurface(0.62, 26), { marginBottom: insets.bottom }]} testID="fj-time-sheet">
          {/* Liquid-glass sheen across the top of the card. */}
          {!GLASS_LITE && <View pointerEvents="none" style={styles.sheen} />}
          <View style={styles.headRow}>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.preview} testID="fj-time-preview">{formatWheelTime(t)}</Text>
          </View>

          {visible && (
            <View style={styles.wheels}>
              <View pointerEvents="none" style={[styles.band, !GLASS_LITE && styles.bandGlass]} />
              <Wheel label="Hour" testID="fj-wheel-hour" width={70} items={HOURS} index={t.hour - 1}
                onChange={(i) => setT(p => ({ ...p, hour: i + 1 }))} />
              <Text style={styles.colon}>:</Text>
              <Wheel label="Minute" testID="fj-wheel-minute" width={70} items={MINUTES} index={t.minute}
                onChange={(i) => setT(p => ({ ...p, minute: i }))} />
              <Wheel label="AM or PM" testID="fj-wheel-ampm" width={70} items={AMPM} index={t.pm ? 1 : 0}
                onChange={(i) => setT(p => ({ ...p, pm: i === 1 }))} />
              {/* Fade the wheel ends into the glass. */}
              <View pointerEvents="none" style={[styles.fade, styles.fadeTop]} />
              <View pointerEvents="none" style={[styles.fade, styles.fadeBottom]} />
            </View>
          )}

          <Pressable
            style={(s) => [styles.setBtn, focusRingStyle(s)]}
            onPress={() => onSet(t)}
            testID="fj-time-set"
            accessibilityRole="button"
            accessibilityLabel={`Set ${formatWheelTime(t)}`}
          >
            <Text style={styles.setTxt}>Set {formatWheelTime(t)}</Text>
          </Pressable>
          <View style={styles.footRow}>
            {onClear ? (
              <Pressable onPress={onClear} style={(s) => [styles.ghost, focusRingStyle(s)]} testID="fj-time-clear" accessibilityRole="button" accessibilityLabel="Clear this time">
                <Text style={styles.ghostTxt}>Clear</Text>
              </Pressable>
            ) : <View />}
            <Pressable onPress={onCancel} style={(s) => [styles.ghost, focusRingStyle(s)]} testID="fj-time-cancel" accessibilityRole="button" accessibilityLabel="Cancel">
              <Text style={styles.ghostTxt}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ── The field that opens it ────────────────────────────────────────────────
export function TimeField({ label, value, placeholder, onChange, defaultTime, optional, testID }: {
  label: string;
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
  const shown = value.trim();

  const openSheet = () => { setStart(parseWheelTime(value) ?? defaultTime()); setOpen(true); };

  return (
    <>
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

const styles = StyleSheet.create({
  backdropWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 22 },
  backdropTint: { backgroundColor: GLASS_LITE ? 'rgba(14,39,64,0.45)' : 'rgba(14,39,64,0.18)' },
  card: {
    width: '100%', maxWidth: 360, borderRadius: 28, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 10,
    gap: 14, overflow: 'hidden',
  },
  sheen: {
    position: 'absolute', left: 0, right: 0, top: 0, height: 120,
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    ...Platform.select({
      web: { backgroundImage: 'linear-gradient(rgba(255,255,255,0.45), rgba(255,255,255,0))' } as any,
      default: { backgroundColor: 'rgba(255,255,255,0.18)', height: 56 },
    }),
  },
  headRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  title: { fontFamily: theme.fonts.displayBold, fontSize: 17, color: c.ink },
  preview: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: c.darkGold },
  wheels: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, position: 'relative' },
  band: {
    position: 'absolute', left: 4, right: 4, top: PAD, height: ITEM_H,
    borderRadius: 14, backgroundColor: '#F3EBDD',
  },
  // Clear glass strip for the chosen row.
  bandGlass: {
    backgroundColor: 'rgba(255,255,255,0.55)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)',
    ...Platform.select({
      web: { boxShadow: '0 4px 14px rgba(11,29,58,0.10), inset 0 1px 0 rgba(255,255,255,1)' } as any,
      default: { shadowColor: '#0B1D3A', shadowOpacity: 0.1, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
    }),
  },
  fade: { position: 'absolute', left: 0, right: 0, height: ITEM_H * 1.2 },
  fadeTop: { top: 0, ...Platform.select({ web: { backgroundImage: 'linear-gradient(rgba(246,248,250,0.85), rgba(246,248,250,0))' } as any, default: {} }) },
  fadeBottom: { bottom: 0, ...Platform.select({ web: { backgroundImage: 'linear-gradient(rgba(246,248,250,0), rgba(246,248,250,0.85))' } as any, default: {} }) },
  colon: { fontFamily: theme.fonts.displayBold, fontSize: 24, color: c.ink, marginTop: -4 },
  item: { height: ITEM_H, alignItems: 'center', justifyContent: 'center' },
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
  fieldTxt: { flex: 1, fontFamily: theme.fonts.bodySemiBold, fontSize: 15, color: c.ink },
  fieldPlaceholder: { fontFamily: theme.fonts.body, fontSize: 14, color: c.muted },
});
