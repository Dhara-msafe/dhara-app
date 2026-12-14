/**
 * Font Scaling Utility
 *
 * Fetches Android system font scale and applies it to StyleSheet definitions.
 * Respects user accessibility settings for text size.
 *
 * Usage:
 *   const fontScale = useFontScale();
 *   const styles = getConsentStyles(fontScale);
 */

import { Platform, PixelRatio } from 'react-native';

/**
 * Get the system font scale factor from Android settings.
 * Returns a multiplier (1.0 = normal, 1.3 = large, 1.5+ = extra large)
 *
 * @returns Promise<number> - Font scale factor (default 1 if error or not Android)
 */
export async function getSystemFontScale(): Promise<number> {
  if (Platform.OS !== 'android') {
    return 1; // iOS handles font scaling differently via native settings
  }

  try {
    const fontScale = PixelRatio.getFontScale();

    if (!fontScale || fontScale <= 0) {
      console.warn('Invalid font scale retrieved:', fontScale);
      return 1;
    }

    return fontScale;
  } catch (error) {
    console.warn('Failed to get system font scale:', error);
    return 1;
  }
}

/**
 * Scale a single font size by the system scale factor.
 *
 * @param baseFontSize - Base font size in pixels (e.g., 16)
 * @param systemScale - System scale factor (1 = normal, 1.3 = large, etc.)
 * @returns Scaled font size rounded to nearest integer
 */
export function scaledFontSize(baseFontSize: number, systemScale: number): number {
  return Math.round(baseFontSize * systemScale);
}

/**
 * Transform a StyleSheet object by scaling all fontSize values.
 * Leaves non-font properties untouched.
 *
 * @param baseStyleSheet - Object with style definitions containing fontSize
 * @param systemScale - System scale factor
 * @returns New object with scaled fontSize values
 */
export function createScaledStyles(
  baseStyleSheet: Record<string, any>,
  systemScale: number
): Record<string, any> {
  const scaledStyles: Record<string, any> = {};

  for (const [key, style] of Object.entries(baseStyleSheet)) {
    scaledStyles[key] = { ...style };

    // Scale fontSize if it exists
    if (style.fontSize && typeof style.fontSize === 'number') {
      scaledStyles[key].fontSize = scaledFontSize(style.fontSize, systemScale);
    }

    // Also scale lineHeight proportionally if it exists and is a number
    if (style.lineHeight && typeof style.lineHeight === 'number') {
      scaledStyles[key].lineHeight = Math.round(style.lineHeight * systemScale);
    }
  }

  return scaledStyles;
}

/**
 * Convenience function: scale multiple font sizes at once.
 * Useful for creating a scaled typography scale.
 *
 * @param fontSizes - Object mapping names to font sizes
 * @param systemScale - System scale factor
 * @returns Object with scaled font sizes
 */
export function createScaledFontSizes(
  fontSizes: Record<string, number>,
  systemScale: number
): Record<string, number> {
  const scaled: Record<string, number> = {};

  for (const [name, size] of Object.entries(fontSizes)) {
    scaled[name] = scaledFontSize(size, systemScale);
  }

  return scaled;
}
