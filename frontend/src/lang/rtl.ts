/** Languages written from right to left. The layout that goes with them is in ./direction. */
const RTL_LANGUAGES = ['ur', 'sd', 'ks'];

/** Letters that are written from right to left. */
export const ARABIC_LETTERS = /[\u0600-\u06FF]/;

export function isRtlLanguage(code: string): boolean {
  return RTL_LANGUAGES.includes(code);
}

// Set by ./direction, so that files without react-native in them can ask too.
let layout: () => boolean = () => false;

export function setLayoutCheck(check: () => boolean): void {
  layout = check;
}

/** True while screens are laid out from right to left. */
export function isRtlLayout(): boolean {
  return layout();
}
