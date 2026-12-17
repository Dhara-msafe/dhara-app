/**
 * 17 Dec 2026 (Callistus): DHARA is made in India, so every phone field for
 * the person's own number starts with +91 already filled in. A small button
 * in front of the box opens a list to change the country code if needed.
 *
 * The number is still saved as one text value: "+91 98765 43210". The server
 * (services/whatsapp.py to_e164) already reads that shape.
 */

export type Country = { iso: string; name: string; dial: string };

export const DEFAULT_COUNTRY_ISO = 'IN';

/** How many of the first COUNTRIES show under "Suggested". */
export const SUGGESTED_COUNT = 9;

/** India first, then neighbours and places many Indians live or travel to,
 *  then the rest A to Z. Dial codes only (no area codes). */
export const COUNTRIES: Country[] = [
  { iso: 'IN', name: 'India', dial: '91' },
  { iso: 'AE', name: 'United Arab Emirates', dial: '971' },
  { iso: 'SA', name: 'Saudi Arabia', dial: '966' },
  { iso: 'US', name: 'United States', dial: '1' },
  { iso: 'GB', name: 'United Kingdom', dial: '44' },
  { iso: 'CA', name: 'Canada', dial: '1' },
  { iso: 'AU', name: 'Australia', dial: '61' },
  { iso: 'SG', name: 'Singapore', dial: '65' },
  { iso: 'NP', name: 'Nepal', dial: '977' },
  { iso: 'BD', name: 'Bangladesh', dial: '880' },
  { iso: 'LK', name: 'Sri Lanka', dial: '94' },
  { iso: 'BT', name: 'Bhutan', dial: '975' },
  { iso: 'MV', name: 'Maldives', dial: '960' },
  { iso: 'PK', name: 'Pakistan', dial: '92' },
  { iso: 'AF', name: 'Afghanistan', dial: '93' },
  { iso: 'AR', name: 'Argentina', dial: '54' },
  { iso: 'AT', name: 'Austria', dial: '43' },
  { iso: 'BH', name: 'Bahrain', dial: '973' },
  { iso: 'BE', name: 'Belgium', dial: '32' },
  { iso: 'BR', name: 'Brazil', dial: '55' },
  { iso: 'KH', name: 'Cambodia', dial: '855' },
  { iso: 'CN', name: 'China', dial: '86' },
  { iso: 'DK', name: 'Denmark', dial: '45' },
  { iso: 'EG', name: 'Egypt', dial: '20' },
  { iso: 'FJ', name: 'Fiji', dial: '679' },
  { iso: 'FI', name: 'Finland', dial: '358' },
  { iso: 'FR', name: 'France', dial: '33' },
  { iso: 'DE', name: 'Germany', dial: '49' },
  { iso: 'GH', name: 'Ghana', dial: '233' },
  { iso: 'GR', name: 'Greece', dial: '30' },
  { iso: 'HK', name: 'Hong Kong', dial: '852' },
  { iso: 'ID', name: 'Indonesia', dial: '62' },
  { iso: 'IR', name: 'Iran', dial: '98' },
  { iso: 'IQ', name: 'Iraq', dial: '964' },
  { iso: 'IE', name: 'Ireland', dial: '353' },
  { iso: 'IL', name: 'Israel', dial: '972' },
  { iso: 'IT', name: 'Italy', dial: '39' },
  { iso: 'JP', name: 'Japan', dial: '81' },
  { iso: 'JO', name: 'Jordan', dial: '962' },
  { iso: 'KE', name: 'Kenya', dial: '254' },
  { iso: 'KW', name: 'Kuwait', dial: '965' },
  { iso: 'LB', name: 'Lebanon', dial: '961' },
  { iso: 'MY', name: 'Malaysia', dial: '60' },
  { iso: 'MU', name: 'Mauritius', dial: '230' },
  { iso: 'MX', name: 'Mexico', dial: '52' },
  { iso: 'MM', name: 'Myanmar', dial: '95' },
  { iso: 'NL', name: 'Netherlands', dial: '31' },
  { iso: 'NZ', name: 'New Zealand', dial: '64' },
  { iso: 'NG', name: 'Nigeria', dial: '234' },
  { iso: 'NO', name: 'Norway', dial: '47' },
  { iso: 'OM', name: 'Oman', dial: '968' },
  { iso: 'PH', name: 'Philippines', dial: '63' },
  { iso: 'PL', name: 'Poland', dial: '48' },
  { iso: 'PT', name: 'Portugal', dial: '351' },
  { iso: 'QA', name: 'Qatar', dial: '974' },
  { iso: 'RU', name: 'Russia', dial: '7' },
  { iso: 'SC', name: 'Seychelles', dial: '248' },
  { iso: 'ZA', name: 'South Africa', dial: '27' },
  { iso: 'KR', name: 'South Korea', dial: '82' },
  { iso: 'ES', name: 'Spain', dial: '34' },
  { iso: 'SE', name: 'Sweden', dial: '46' },
  { iso: 'CH', name: 'Switzerland', dial: '41' },
  { iso: 'TW', name: 'Taiwan', dial: '886' },
  { iso: 'TZ', name: 'Tanzania', dial: '255' },
  { iso: 'TH', name: 'Thailand', dial: '66' },
  { iso: 'TR', name: 'Turkey', dial: '90' },
  { iso: 'UG', name: 'Uganda', dial: '256' },
  { iso: 'UA', name: 'Ukraine', dial: '380' },
  { iso: 'VN', name: 'Vietnam', dial: '84' },
];

export function countryByIso(iso: string | null | undefined): Country {
  return COUNTRIES.find((c) => c.iso === iso) || COUNTRIES[0];
}

/** Emoji flag from the two-letter code (shows as letters where a font has no flags). */
export function flagOf(iso: string): string {
  return iso.toUpperCase().replace(/./g, (ch) => String.fromCodePoint(127397 + ch.charCodeAt(0)));
}

export function searchCountries(q: string): Country[] {
  const s = (q || '').trim().toLowerCase().replace(/^\+/, '');
  if (!s) return COUNTRIES;
  return COUNTRIES.filter((c) =>
    c.name.toLowerCase().includes(s) || c.dial.startsWith(s) || c.iso.toLowerCase() === s);
}

/**
 * Reads a saved number back into (country, local part).
 * "+91 98765 43210" -> India, "98765 43210"; "+971 50 123 4567" -> UAE.
 * A number with no "+" (old accounts) is taken as Indian.
 * When two countries share a code (+1), the one already chosen wins.
 */
export function splitPhone(value: string | null | undefined, preferIso?: string): { country: Country; national: string } {
  const raw = (value || '').trim();
  if (!raw.startsWith('+') && !raw.startsWith('00')) {
    let local = raw;
    const d = raw.replace(/\D/g, '');
    if (d.length === 12 && d.startsWith('91')) local = d.slice(2);
    else if (d.length === 11 && d.startsWith('0')) local = d.slice(1);
    return { country: countryByIso(preferIso || DEFAULT_COUNTRY_ISO), national: local };
  }
  const afterPlus = raw.replace(/^(\+|00)/, '');
  const digits = afterPlus.replace(/\D/g, '');
  let best: Country | null = null;
  for (const c of COUNTRIES) {
    if (!digits.startsWith(c.dial)) continue;
    if (!best || c.dial.length > best.dial.length || (c.dial === best.dial && c.iso === preferIso)) best = c;
  }
  if (!best) return { country: countryByIso(preferIso || DEFAULT_COUNTRY_ISO), national: afterPlus };
  // Keep the person's own spacing in the local part.
  let seen = 0; let i = 0;
  while (i < afterPlus.length && seen < best.dial.length) { if (/\d/.test(afterPlus[i])) seen++; i++; }
  return { country: best, national: afterPlus.slice(i).replace(/^[\s\-().]+/, '') };
}

/** Local digits only, without a leading trunk 0 ("098765..." -> "98765..."). */
export function nationalDigits(national: string): string {
  return (national || '').replace(/\D/g, '').replace(/^0+/, '');
}

/** "+91 98765 43210" (empty string when nothing is typed). */
export function joinPhone(country: Country, national: string): string {
  const d = nationalDigits(national);
  if (!d) return '';
  const local = country.iso === 'IN' && d.length === 10 ? `${d.slice(0, 5)} ${d.slice(5)}` : d;
  return `+${country.dial} ${local}`;
}

/** Whole saved value -> E.164 ("+919876543210"), '' when nothing typed.
 *  Same shape the server's to_e164 makes for WhatsApp. */
export function toE164(value: string, preferIso?: string): string {
  const { country, national } = splitPhone(value, preferIso);
  const d = nationalDigits(national);
  return d ? `+${country.dial}${d}` : '';
}

/** Problem text, or null when the number looks right. */
export function phoneProblem(country: Country, national: string): string | null {
  const d = nationalDigits(national);
  if (!d) return 'Please enter your phone number.';
  if (country.iso === 'IN') {
    if (d.length !== 10 || !/^[6-9]/.test(d)) return 'An Indian mobile number has 10 digits and starts with 6, 7, 8 or 9.';
    return null;
  }
  if (d.length < 4 || country.dial.length + d.length > 15) return 'Please check the phone number.';
  return null;
}

/** Same check on a whole saved value ("+91 98765 43210"). */
export function fullPhoneProblem(value: string, preferIso?: string): string | null {
  const { country, national } = splitPhone(value, preferIso);
  return phoneProblem(country, national);
}
