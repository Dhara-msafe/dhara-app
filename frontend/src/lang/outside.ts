/**
 * The chosen language for text shown outside the app's screens: notifications
 * drawn by the phone itself, and their buttons.
 *
 * These also run while the app is closed (Android starts only the background
 * task), when no screen has set the language yet, so the last chosen language
 * is kept on the phone.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getAppLang } from './store';

const K_LANG = 'dhara.lang.outside.v1';
let known = false;

/** Called by AuthProvider with the language the person is using. */
export async function rememberAppLang(code: string): Promise<void> {
  known = true;
  try { await AsyncStorage.setItem(K_LANG, code); } catch { /* English until next time */ }
}

export type Say = { lang: string; say: (text: string) => string };

/** `say(line)` gives the line in the chosen language, or the line itself. Never throws. */
export async function outsideWords(): Promise<Say> {
  try {
    const lang = known ? getAppLang() : (await AsyncStorage.getItem(K_LANG)) || getAppLang();
    if (lang === 'en') return { lang, say: (text) => text };
    const { translate } = await import('./translate');
    const one = (text: string) => translate(text, lang);
    return {
      lang,
      // "●━━○──⚑\n6.2 km to go · about 12 min": whole line first, then its parts.
      say: (text) => text.split('\n').map((line) => {
        const whole = one(line);
        return whole !== line ? whole : line.split(' · ').map(one).join(' · ');
      }).join('\n'),
    };
  } catch {
    return { lang: 'en', say: (text) => text };
  }
}
