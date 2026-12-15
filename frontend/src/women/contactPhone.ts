/** Pure helpers for numbers picked from the phone book (no react-native). */
/** Indian numbers: keep a leading +, drop spaces/dashes; "0" trunk prefix removed. */
export function cleanPickedPhone(raw: string | null | undefined): string {
  let s = String(raw || '').replace(/[^\d+]/g, '');
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (!s.startsWith('+') && s.length === 11 && s.startsWith('0')) s = s.slice(1);
  return s;
}

/** Prefer a mobile number; else the first one. */
export function choosePhone(phones: { number?: string | null; label?: string | null }[]): string {
  const withNum = phones.filter(p => p.number);
  const mobile = withNum.find(p => /mobile|cell/i.test(p.label || ''));
  return cleanPickedPhone((mobile || withNum[0])?.number);
}

