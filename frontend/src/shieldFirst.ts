/**
 * 30 Dec 2026 (Callistus): what stands first follows the person's gender.
 *
 * For a man, Women's Shield is not on Home: the same safety tools (Head Out,
 * Trusted Circle, Evidence Locker) stand there without the Shield's name, and
 * the Shield itself stays in All help. Everyone else, and anyone who has not
 * told us (guests, older accounts), sees it as before. A man who picked
 * women's rights or domestic violence as an interest keeps it too: he may be
 * helping someone.
 */
type Who = { gender?: string | null } | null | undefined;

export const isMale = (user: Who): boolean => user?.gender === 'male';
export const isFemale = (user: Who): boolean => user?.gender === 'female';

export function shieldOnHome(user: Who, interests: readonly string[] = []): boolean {
  return !isMale(user) || interests.includes('women') || interests.includes('domestic');
}
