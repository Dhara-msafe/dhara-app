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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-10-03" -> "3 Oct 2026"; anything else is shown as it came. */
export function checkedOnLabel(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  return m && month ? `${Number(m[3])} ${month} ${m[1]}` : iso;
}
