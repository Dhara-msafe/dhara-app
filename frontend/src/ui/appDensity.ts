/**
 * App-wide "zoom out" for the phone app (Callistus, 12 Dec 2026: "all the
 * screens look very zoomed in, have them zoomed out").
 *
 * Text was already drawn at APP_TEXT_SIZE (fontScaleCap.ts), but paddings,
 * gaps, button heights, cards and icon boxes kept their full size, so screens
 * still felt large. This scales the SPACE AND SIZE numbers in every
 * StyleSheet.create() by APP_LAYOUT_SIZE, so the whole layout shrinks together
 * with the text, like zooming a web page out.
 *
 * - Loaded from index.js BEFORE expo-router, so it runs before any screen
 *   module calls StyleSheet.create (screens load before app/_layout.tsx).
 * - Only StyleSheet styles are scaled; one-off inline styles, safe-area
 *   insets and percentages are left as they are.
 * - Border widths, flex, opacity, z-index, shadows and values of 2 or less
 *   (hairlines) are never touched. Font sizes are scaled at render time by the
 *   Text wrapper in fontScaleCap.ts, not here, so nothing is scaled twice.
 * - Phone app only. The web preview is unchanged unless the demo build flag
 *   EXPO_PUBLIC_DENSITY_ON_WEB=true is set (layout only).
 */
import { Platform, StyleSheet } from 'react-native';

/** Share of the designed size used for spacing and boxes on the phone. */
export const APP_LAYOUT_SIZE = 0.82;

const WEB_DEMO = process.env.EXPO_PUBLIC_DENSITY_ON_WEB === 'true';

const SIZE_KEYS = new Set([
  'padding', 'paddingTop', 'paddingBottom', 'paddingLeft', 'paddingRight',
  'paddingHorizontal', 'paddingVertical', 'paddingStart', 'paddingEnd',
  'margin', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight',
  'marginHorizontal', 'marginVertical', 'marginStart', 'marginEnd',
  'gap', 'rowGap', 'columnGap',
  'width', 'height', 'minWidth', 'minHeight', 'maxWidth', 'maxHeight',
  'top', 'bottom', 'left', 'right', 'start', 'end',
  'borderRadius', 'borderTopLeftRadius', 'borderTopRightRadius',
  'borderBottomLeftRadius', 'borderBottomRightRadius',
]);
const TEXT_KEYS = new Set(['fontSize', 'lineHeight']);

export function scaleNumber(v: number, k: number): number {
  if (!Number.isFinite(v) || Math.abs(v) <= 2) return v;
  return Math.round(v * k * 2) / 2;
}

/** Pure: one style object with its size numbers scaled. */
export function scaleStyle(style: Record<string, any>, k: number, textK: number | null = null): Record<string, any> {
  if (!style || typeof style !== 'object' || Array.isArray(style)) return style;
  const out: Record<string, any> = {};
  for (const key of Object.keys(style)) {
    const v = style[key];
    if (typeof v === 'number' && SIZE_KEYS.has(key)) out[key] = scaleNumber(v, k);
    else if (typeof v === 'number' && textK != null && TEXT_KEYS.has(key)) out[key] = scaleNumber(v, textK);
    else out[key] = v;
  }
  return out;
}

let installed = false;
export function installAppDensity(): void {
  if (installed) return;
  const onWeb = Platform.OS === 'web';
  if (onWeb && !WEB_DEMO) return;
  installed = true;
  try {
    const original = StyleSheet.create.bind(StyleSheet);
    const textK = null; // text is scaled at render by fontScaleCap (phone); the web demo scales it in the page
    (StyleSheet as any).create = (styles: Record<string, any>) => {
      const next: Record<string, any> = {};
      for (const name of Object.keys(styles ?? {})) next[name] = scaleStyle(styles[name], APP_LAYOUT_SIZE, textK);
      return original(next);
    };
  } catch {
    // If StyleSheet ever stops being patchable, screens keep their designed size.
  }
}

installAppDensity();
