/**
 * React Hook: useFontScale
 *
 * Fetches the Android system font scale on mount and provides it to components.
 * Caches the result to avoid repeated system calls.
 *
 * Usage:
 *   const fontScale = useFontScale();
 *   const styles = getMyStyles(fontScale);
 */

import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { getSystemFontScale } from '../fontScaling';

// Cache the font scale to avoid repeated fetches
let cachedFontScale: number | null = null;

export function useFontScale(): number {
  const [fontScale, setFontScale] = useState<number>(1);

  useEffect(() => {
    // If we already have a cached value, use it immediately
    if (cachedFontScale !== null) {
      setFontScale(cachedFontScale);
      return;
    }

    // Fetch the system font scale on mount
    if (Platform.OS === 'android') {
      getSystemFontScale().then((scale) => {
        cachedFontScale = scale;
        setFontScale(scale);
      });
    } else {
      // Non-Android platforms don't need scaling
      setFontScale(1);
    }
  }, []);

  return fontScale;
}

/**
 * Reset the cached font scale (useful for testing or force-refresh scenarios)
 */
export function resetFontScaleCache(): void {
  cachedFontScale = null;
}
