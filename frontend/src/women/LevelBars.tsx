/**
 * Sound bars for the Evidence locker (17 Dec 2026, Callistus picked style A).
 *
 * - LevelBars: live bars in the recording card. The middle bars are tallest,
 *   and every bar jumps with the current mic level, like a voice recorder.
 * - Waveform: the small "sound picture" on a saved voice note, filled up to
 *   the play position.
 *
 * Levels are numbers 0..1. Nothing here touches the audio itself.
 */
import React from 'react';
import { View } from 'react-native';

/** expo-audio metering is dBFS (about -60 quiet .. 0 loud). Map to 0..1. */
export function meterToLevel(db: number | undefined | null): number {
  if (typeof db !== 'number' || !isFinite(db)) return 0;
  const v = Math.max(0, Math.min(1, (db + 50) / 40)); // -50 dB -> 0, -10 dB -> 1
  return Math.pow(v, 0.7); // lift quiet speech so the bars visibly move
}

/** Shrink a long level history into `n` buckets (peak of each bucket). */
export function bucketLevels(levels: number[], n = 48): number[] {
  if (levels.length === 0) return [];
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i * levels.length) / n);
    const b = Math.max(a + 1, Math.floor(((i + 1) * levels.length) / n));
    let m = 0;
    for (let j = a; j < b && j < levels.length; j++) m = Math.max(m, levels[j]);
    out.push(Math.round(m * 100) / 100);
  }
  return out;
}

// Fixed per-bar wobble so neighbouring bars never look identical.
const WOBBLE = [0.62, 0.9, 0.74, 1, 0.68, 0.86, 0.58, 0.95, 0.7, 0.82, 0.64, 0.98, 0.76, 0.88, 0.6];

type LiveProps = {
  /** Most recent levels, newest last (0..1). */
  levels: number[];
  count?: number;
  height?: number;
  color: string;
  /** Quiet state: a flat dotted line. */
  idle?: boolean;
  dim?: boolean;
  testID?: string;
};

export function LevelBars({ levels, count = 29, height = 84, color, idle, dim, testID }: LiveProps) {
  const mid = (count - 1) / 2;
  const recent = levels.slice(-count);
  const bars = [];
  for (let i = 0; i < count; i++) {
    const dist = Math.abs(i - mid) / (mid + 2);
    const shape = 1 - dist; // tallest in the middle
    // Each bar reads a slightly different moment so the row ripples.
    const lv = recent.length ? recent[(i * 7 + recent.length) % recent.length] : 0;
    const latest = recent.length ? recent[recent.length - 1] : 0;
    const mix = idle ? 0 : 0.55 * latest + 0.45 * lv;
    const h = idle ? 4 : Math.max(5, Math.round(height * shape * mix * WOBBLE[i % WOBBLE.length]));
    bars.push(
      <View
        key={i}
        style={{ width: 5, height: h, borderRadius: 3, backgroundColor: color, opacity: dim ? 0.45 : 1 }}
      />,
    );
  }
  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ height, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 }}
    >
      {bars}
    </View>
  );
}

type WaveProps = {
  levels: number[];
  /** 0..1 of the note already played. */
  progress?: number;
  color: string;
  rest: string;
  height?: number;
  testID?: string;
};

export function Waveform({ levels, progress = 0, color, rest, height = 28, testID }: WaveProps) {
  const lv = levels.length ? levels : new Array(48).fill(0.12);
  const on = Math.round(progress * lv.length);
  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ height, flexDirection: 'row', alignItems: 'center', gap: 2 }}
    >
      {lv.map((v, i) => (
        <View
          key={i}
          style={{
            flex: 1, maxWidth: 4, borderRadius: 2,
            height: Math.max(3, Math.round(height * (0.12 + 0.88 * v))),
            backgroundColor: i < on ? color : rest,
          }}
        />
      ))}
    </View>
  );
}
