/**
 * Family Journey — phone-alarm style time picker (15 Dec 2026, Callistus).
 *
 * Tapping a time field opens a sheet with three scrolling wheels: hour
 * (1–12), minute (00–59) and AM / PM. The middle row is the chosen value.
 * Plain JS (ScrollView + snapping), so it looks and works the same on
 * Android, iPhone and the web app — no native date-picker module needed.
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

// ── One scrolling wheel ────────────────────────────────────────────────────
function Wheel({ items, index, onChange, label, testID, width }: {
  items: string[]; index: number; onChange: (i: number) => void; label: string; testID: string; width: number;
}) {
  const ref = useRef<ScrollViewInstance>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastIndex = useRef(index);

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
    if (i !== lastIndex.current) { lastIndex.current = i; onChange(i); }
  }, [items.length, onChange]);

  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    const i = Math.max(0, Math.min(items.length - 1, Math.round(y / ITEM_H)));
    if (i !== lastIndex.current) { lastIndex.current = i; onChange(i); }
    // The web has no "momentum ended" event: settle once scrolling stops.
    if (Platform.OS === 'web') {
      if (settleTimer.current) clearTimeout(settleTimer.current);
      settleTimer.current = setTimeout(() => settle(y), 140);
    }
  }, [items.length, onChange, settle]);

  const pick = (i: number) => {
    ref.current?.scrollTo({ y: i * ITEM_H, animated: true });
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
          const dist = Math.abs(i - index);
          return (
            <Pressable
              key={it}
              onPress={() => pick(i)}
              testID={`${testID}-${it}`}
              accessibilityRole="button"
              accessibilityLabel={`${label} ${it}`}
              accessibilityState={{ selected: i === index }}
              // @ts-expect-error web-only snap point
              style={[styles.item, Platform.OS === 'web' && { scrollSnapAlign: 'center' }]}
            >
              <Text
                style={[
                  styles.itemTxt,
                  i === index && styles.itemTxtOn,
                  { opacity: dist === 0 ? 1 : dist === 1 ? 0.55 : 0.25 },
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
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <Pressable style={styles.backdrop} onPress={onCancel} accessibilityLabel="Close time picker">
        <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]} onPress={() => {}} testID="fj-time-sheet">
          <View style={styles.grabber} />
          <View style={styles.headRow}>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.preview} testID="fj-time-preview">{formatWheelTime(t)}</Text>
          </View>

          {visible && (
            <View style={styles.wheels}>
              <View pointerEvents="none" style={styles.band} />
              <Wheel label="Hour" testID="fj-wheel-hour" width={76} items={HOURS} index={t.hour - 1}
                onChange={(i) => setT(p => ({ ...p, hour: i + 1 }))} />
              <Text style={styles.colon}>:</Text>
              <Wheel label="Minute" testID="fj-wheel-minute" width={76} items={MINUTES} index={t.minute}
                onChange={(i) => setT(p => ({ ...p, minute: i }))} />
              <Wheel label="AM or PM" testID="fj-wheel-ampm" width={76} items={AMPM} index={t.pm ? 1 : 0}
                onChange={(i) => setT(p => ({ ...p, pm: i === 1 }))} />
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
        </Pressable>
      </Pressable>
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
  backdrop: { flex: 1, backgroundColor: 'rgba(14,39,64,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: c.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingHorizontal: 20, paddingTop: 10, gap: 14,
  },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.borderStrong },
  headRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  title: { fontFamily: theme.fonts.displayBold, fontSize: 17, color: c.ink },
  preview: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: c.darkGold },
  wheels: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, position: 'relative' },
  band: {
    position: 'absolute', left: 8, right: 8, top: PAD, height: ITEM_H,
    borderRadius: 12, backgroundColor: '#F3EBDD',
  },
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
