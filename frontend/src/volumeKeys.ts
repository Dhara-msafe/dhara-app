/** Volume after a key press on the Settings slider (0 to 1), or null when the
 * key is not one a slider uses. Steps match the slider's own step of 5%. */
export function volumeForKey(key: string, volume: number): number | null {
  const move: Record<string, number> = {
    ArrowRight: 0.05, ArrowUp: 0.05, ArrowLeft: -0.05, ArrowDown: -0.05, PageUp: 0.25, PageDown: -0.25,
  };
  if (key === 'Home') return 0;
  if (key === 'End') return 1;
  if (!(key in move)) return null;
  return Math.round(Math.max(0, Math.min(1, volume + move[key])) * 100) / 100;
}
