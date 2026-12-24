/** Languages written from right to left. The layout that goes with them is in ./direction. */
const RTL_LANGUAGES = ['ur', 'sd', 'ks'];

/** Letters that are written from right to left. */
export const ARABIC_LETTERS = /[\u0600-\u06FF]/;

export function isRtlLanguage(code: string): boolean {
  return RTL_LANGUAGES.includes(code);
}
