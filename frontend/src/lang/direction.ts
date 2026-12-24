/**
 * Right-to-left layout for Urdu, Sindhi and Kashmiri.
 *
 * On the web the whole page turns at once. A phone lays out the app when it
 * starts, so there the turn shows the next time the app is opened.
 */
import { I18nManager, Platform } from 'react-native';
import { isRtlLanguage } from './rtl';
import { getAppLang } from './store';

/** True while screens are laid out from right to left. */
export function isRtlLayout(): boolean {
  return Platform.OS === 'web' ? isRtlLanguage(getAppLang()) : I18nManager.isRTL;
}

/** Called when the chosen language changes. */
export function applyDirection(code: string): void {
  const rtl = isRtlLanguage(code);
  if (Platform.OS === 'web') {
    // Pop-ups are drawn outside the app's own root, so the page itself turns.
    if (typeof document !== 'undefined') document.documentElement.dir = rtl ? 'rtl' : 'ltr';
    return;
  }
  if (I18nManager.isRTL === rtl) return;
  I18nManager.allowRTL(rtl);
  I18nManager.forceRTL(rtl);
}

const FLIPPED: Record<string, string> = {
  'chevron-back': 'chevron-forward',
  'arrow-back': 'arrow-forward',
  'caret-back': 'caret-forward',
};
for (const [back, forward] of Object.entries(FLIPPED)) FLIPPED[forward] = back;

/** "chevron-back-outline" is "chevron-forward-outline" when "back" is to the right. */
export function iconForDirection(name: string): string {
  if (!isRtlLayout()) return name;
  const [, arrow, kind] = /^(\w+-(?:back|forward))(-.+)?$/.exec(name) ?? [];
  return FLIPPED[arrow] ? FLIPPED[arrow] + (kind ?? '') : name;
}
