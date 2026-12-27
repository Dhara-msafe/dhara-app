/**
 * Embassies in New Delhi, numbers checked on 25 Dec 2026. Country names are in
 * the word lists under c_<key>.
 */
export const EMBASSIES = {
  gb: '+91 11 2419 2100',
  us: '+91 11 2419 8000',
  ca: '+91 11 4178 2000',
  au: '+91 11 4139 9900',
  fr: '+91 11 4319 6100',
  de: '+91 11 4419 9199',
  es: '+91 11 4129 3000',
  pt: '+91 11 4607 1001',
  it: '+91 11 2611 4355',
  jp: '+91 11 2687 6564',
  kr: '+91 11 4200 7000',
  cn: '+91 11 2611 2345',
  sa: '+91 11 2410 2000',
  ru: '+91 11 2611 0640',
} as const;

export type EmbassyKey = keyof typeof EMBASSIES;
export const EMBASSY_KEYS = Object.keys(EMBASSIES) as EmbassyKey[];

/** Foreigners Regional Registration Office, the office for foreigners. */
export const FRRO_URL = 'https://indianfrro.gov.in';
/** Ministry of Tourism helpline: free, 24 hours, 12 languages. */
export const TOURIST_HELPLINE = '1363';
