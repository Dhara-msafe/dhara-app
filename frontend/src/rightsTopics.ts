/**
 * Helpers for the Rights tab. Pure module (no React Native imports) so it can
 * be unit-tested with node --test.
 */

/** Interests with no matching card in backend/rights_topics_data.py. */
const NO_OWN_TOPIC = new Set(['cyber', 'labor']);

export function hasOwnRightsTopic(interestKey: string): boolean {
  return !NO_OWN_TOPIC.has(interestKey);
}

/** The topic list, or null when the reply is not one (e.g. an error body). */
export function parseTopics<T extends { id: string; points: string[] }>(data: unknown): T[] | null {
  if (!Array.isArray(data) || data.length === 0) return null;
  const ok = data.every((t) => t && typeof t.id === 'string' && typeof t.title === 'string' && Array.isArray(t.points));
  return ok ? (data as T[]) : null;
}
