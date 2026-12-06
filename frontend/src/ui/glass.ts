/**
 * Shared "glass" surface (owner, 6 Dec): the floating menu bar, the chat
 * cards, the typing field and the listening panel all use the same clear,
 * softly frosted look so the app feels like one piece.
 *
 * Web gets a real backdrop blur. Native surfaces that need a true blur wrap an
 * expo-blur BlurView themselves; this helper is the tint, edge and shadow.
 */
import { Platform } from 'react-native';
import { GLASS_LITE, LITE_SURFACE } from './glassGate';

export function glassSurface(tint = 0.5, blur = 16): any {
  // Light look (see glassGate.ts): same shape, solid colour, no live blur.
  if (GLASS_LITE) {
    return {
      backgroundColor: LITE_SURFACE,
      borderWidth: 1,
      borderColor: 'rgba(11,29,58,0.08)',
      ...Platform.select({
        web: { boxShadow: '0 2px 8px rgba(11,29,58,0.06)' },
        default: { shadowColor: '#0B1D3A', shadowOpacity: 0.06, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
      }),
    };
  }
  return {
    backgroundColor: `rgba(255,255,255,${tint})`,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.9)',
    ...Platform.select({
      web: {
        backdropFilter: `blur(${blur}px) saturate(180%)`,
        WebkitBackdropFilter: `blur(${blur}px) saturate(180%)`,
        boxShadow: '0 6px 22px rgba(11,29,58,0.09), inset 0 1px 0 rgba(255,255,255,0.9)',
      },
      default: {
        shadowColor: '#0B1D3A', shadowOpacity: 0.09, shadowRadius: 12, shadowOffset: { width: 0, height: 5 }, elevation: 2,
      },
    }),
  };
}
