/**
 * App-wide cap on the phone's font-size setting (Android / iOS only).
 *
 * Why: on phones where the system text size is set above normal (common on
 * Android, e.g. a Pixel at ~1.4x), every <Text> / <TextInput> that does not
 * set maxFontSizeMultiplier grew without limit, so sign-in, sign-up and other
 * screens looked "zoomed in" and ran off the screen (APK test, 9 Dec 2026).
 *
 * Owner's call (9 Dec 2026): no screen may look zoomed in, so text stays at
 * its designed size however large the phone's text setting is (cap 1.0, on
 * every Text and TextInput, overriding the per-screen FONT_SCALE_CAP values).
 * A smaller phone setting still makes text smaller.
 *
 * React 19 no longer applies `defaultProps` to function components, so we
 * swap the `Text` and `TextInput` getters on the react-native module for thin
 * wrappers that set maxFontSizeMultiplier.
 *
 * Must be imported before anything renders (first import in app/_layout.tsx).
 * Web is untouched: browsers ignore maxFontSizeMultiplier, and
 * react-native-web's exports cannot be redefined.
 */
import React from 'react';
import { Platform, StyleSheet } from 'react-native';
/** Largest text growth allowed from the phone's text-size setting. */
// 14 Dec 2026 (Callistus): the whole app now follows the phone's font-size
// setting, evenly on every screen, up to 1.2x so nothing overflows.
export const APP_FONT_SCALE_CAP = 1.2;

/**
 * Owner's call (9 Dec 2026, "zoom it out"): every text on the phone app is
 * drawn at 90% of its designed size (font size and line height), so screens
 * feel lighter. Web is unchanged.
 */
// 12 Dec 2026 ("still very zoomed in"): 86%, with spacing and boxes scaled
// to 82% by src/ui/appDensity.ts.
export const APP_TEXT_SIZE = 0.86;

/**
 * 12 Dec 2026: big type shrinks a little more than body text, so titles stop
 * shouting while small text stays easy to read. Body (under 17) uses
 * APP_TEXT_SIZE; 17-21 uses 0.82; 22 and up uses 0.78.
 */
export function textScaleFor(fontSize: number | null | undefined): number {
  if (typeof fontSize !== 'number') return APP_TEXT_SIZE;
  if (fontSize >= 22) return 0.78;
  if (fontSize >= 17) return 0.82;
  return APP_TEXT_SIZE;
}

function scaled(style: any): any {
  if (!style) return style;
  const flat = StyleSheet.flatten(style);
  if (!flat || (flat.fontSize == null && flat.lineHeight == null)) return style;
  const out: any = { ...flat };
  const k = textScaleFor(flat.fontSize);
  if (typeof flat.fontSize === 'number') out.fontSize = Math.round(flat.fontSize * k * 2) / 2;
  if (typeof flat.lineHeight === 'number') out.lineHeight = Math.round(flat.lineHeight * k);
  return out;
}

/**
 * 11 Dec 2026 (Callistus: "have the local languages published perfectly"):
 * Inter / Fraunces have no Indian-script or Arabic-script letters. On the
 * phone, text in those scripts was drawn with a Latin font's line height and
 * fell back glyph by glyph, so tall vowel signs (matras) could be clipped and
 * letters looked uneven. Text that contains such letters now uses the phone's
 * own font (Android: Noto via sans-serif; iOS: System), which carries every
 * Indian script, with the same weight and a line height tall enough for
 * those scripts. Latin-only text keeps Inter.
 */
// Devanagari ... Malayalam/Sinhala (0900-0DFF), Arabic + supplement (0600-08FF),
// Ol Chiki (1C50-1C7F), Meetei Mayek (ABC0-ABFF), Vedic extensions (1CD0-1CFF).
const NON_LATIN_SCRIPT = /[\u0600-\u08FF\u0900-\u0DFF\u1C50-\u1C7F\u1CD0-\u1CFF\uABC0-\uABFF]/;

function textOf(children: any): string {
  if (children == null || typeof children === 'boolean') return '';
  if (typeof children === 'string' || typeof children === 'number') return String(children);
  if (Array.isArray(children)) return children.map(textOf).join('');
  // Nested <Text> children: look one level in (their own wrapper handles them too).
  if (children.props && children.props.children !== undefined) return textOf(children.props.children);
  return '';
}

export function hasLocalScript(children: any): boolean {
  return NON_LATIN_SCRIPT.test(textOf(children));
}

function weightOf(family: string, fontWeight: any): number {
  const w = Number(fontWeight);
  if (w) return w;
  if (fontWeight === 'bold') return 700;
  if (/Black|ExtraBold/i.test(family)) return 800;
  if (/SemiBold/i.test(family)) return 600;
  if (/Bold/i.test(family)) return 700;
  if (/Medium/i.test(family)) return 500;
  return 400;
}

/** Style for text that holds Indian-script / Arabic-script letters. */
export function localScriptStyle(flat: any, os: string = Platform.OS): any {
  const family = typeof flat?.fontFamily === 'string' ? flat.fontFamily : '';
  const out: any = { ...(flat || {}) };
  if (family && /^(Inter|Fraunces)/i.test(family)) {
    const w = weightOf(family, flat.fontWeight);
    if (os === 'android') {
      // sans-serif-medium is the only medium face Android names; bold via weight.
      out.fontFamily = w >= 700 ? 'sans-serif' : w >= 500 ? 'sans-serif-medium' : 'sans-serif';
      out.fontWeight = w >= 700 ? 'bold' : 'normal';
    } else {
      out.fontFamily = 'System';
      out.fontWeight = String(w);
    }
  }
  if (typeof out.fontSize === 'number' && typeof out.lineHeight === 'number') {
    const min = Math.ceil(out.fontSize * 1.45);
    if (out.lineHeight < min) out.lineHeight = min;
  }
  return out;
}

function withCap<P extends { maxFontSizeMultiplier?: number | null }>(Inner: React.ComponentType<P>, name: string) {
  const Capped = (props: P) => {
    // 0 / null / undefined mean "no limit" to React Native: replace with the cap.
    const own = props.maxFontSizeMultiplier;
    const cap = own && own > 0 ? Math.min(own, APP_FONT_SCALE_CAP) : APP_FONT_SCALE_CAP;
    let style = scaled((props as any).style);
    if (name === 'Text' && hasLocalScript((props as any).children)) {
      style = localScriptStyle(StyleSheet.flatten(style));
    }
    return React.createElement(Inner, { ...props, style, maxFontSizeMultiplier: cap });
  };
  Capped.displayName = name;
  // Keep statics such as TextInput.State.
  Object.keys(Inner).forEach((k) => {
    if (!(k in Capped)) (Capped as any)[k] = (Inner as any)[k];
  });
  return Capped;
}

let installed = false;
export function installFontScaleCap(): void {
  if (installed || Platform.OS === 'web') return;
  installed = true;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const RN = require('react-native');
    const CappedText = withCap(RN.Text, 'Text');
    const CappedTextInput = withCap(RN.TextInput, 'TextInput');
    Object.defineProperty(RN, 'Text', { configurable: true, enumerable: true, get: () => CappedText });
    Object.defineProperty(RN, 'TextInput', { configurable: true, enumerable: true, get: () => CappedTextInput });
  } catch {
    // If the module shape ever changes, fall back to per-screen caps.
  }
}

installFontScaleCap();
