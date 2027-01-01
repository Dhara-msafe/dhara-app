/**
 * The languages DHARA can write to someone else in (24 Dec 2026). The same list
 * as MESSAGE_LANGUAGES in backend/services/lang_text.py: a new one needs its
 * email and page words there first.
 */
import { translate } from './lang/translate';

export type MessageLanguage = 'en' | 'hi' | 'te' | 'ta' | 'kn' | 'ml' | 'mr' | 'bn' | 'gu' | 'pa' | 'or' | 'as' | 'ne' | 'ur' | 'sd' | 'mai' | 'kok' | 'sa' | 'doi' | 'ks' | 'brx' | 'mni' | 'sat';

export const MESSAGE_LANGUAGES: { code: MessageLanguage; native: string }[] = [
  { code: 'en', native: 'English' },
  { code: 'hi', native: 'हिन्दी' },
  { code: 'te', native: 'తెలుగు' },
  { code: 'ta', native: 'தமிழ்' },
  { code: 'kn', native: 'ಕನ್ನಡ' },
  { code: 'ml', native: 'മലയാളം' },
  { code: 'mr', native: 'मराठी' },
  { code: 'bn', native: 'বাংলা' },
  { code: 'gu', native: 'ગુજરાતી' },
  { code: 'pa', native: 'ਪੰਜਾਬੀ' },
  { code: 'ur', native: 'اردو' },
  { code: 'or', native: 'ଓଡ଼ିଆ' },
  { code: 'as', native: 'অসমীয়া' },
  { code: 'ne', native: 'नेपाली' },
  { code: 'sd', native: 'سنڌي' },
  { code: 'mai', native: 'मैथिली' },
  { code: 'kok', native: 'कोंकणी' },
  { code: 'sa', native: 'संस्कृतम्' },
  { code: 'doi', native: 'डोगरी' },
  { code: 'ks', native: 'کٲشُر' },
  { code: 'brx', native: "बर'" },
  { code: 'mni', native: 'মৈতৈলোন্' },
  { code: 'sat', native: 'ᱥᱟᱱᱛᱟᱲᱤ' },
];

/** The ones Meta lets us use for WhatsApp, besides English. Same as TEMPLATE_LANGS in backend/services/whatsapp.py. */
export const WHATSAPP_LANGUAGES: readonly string[] = ['hi', 'te', 'ta', 'kn', 'ml', 'mr', 'bn', 'gu', 'pa', 'ur'];

export function isMessageLanguage(code: unknown): code is MessageLanguage {
  return MESSAGE_LANGUAGES.some((l) => l.code === code);
}

/** What to preselect: people mostly write to others in the language they use. */
export function startingMessageLanguage(appLang?: string | null): MessageLanguage {
  return isMessageLanguage(appLang) ? appLang : 'en';
}

/** Our own sentence for someone else, in their language. */
export function messageIn(text: string, code: MessageLanguage): string {
  return translate(text, code);
}

/** The link opens in their language too (read by languageFromAddress). */
export function linkIn(url: string, code: MessageLanguage): string {
  if (code === 'en') return url;
  return `${url}${url.includes('?') ? '&' : '?'}lang=${code}`;
}

/** Web only: the ?lang= a shared DHARA link was opened with. */
export function languageFromAddress(search: string | undefined): MessageLanguage | null {
  const code = new URLSearchParams(search ?? '').get('lang');
  return isMessageLanguage(code) ? code : null;
}
