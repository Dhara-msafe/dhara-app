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

/**
 * Lines kept out of the information pop-up until a lawyer has confirmed them
 * (24 Dec 2026). They are counted by position, so the same line is left out
 * in every language. The text itself is not changed.
 *   arrest 3: "under 7 years, arrest is not automatic"
 *   fir 1: officer punishable under Sec 199(c) BNS
 *   fir 2: "FIR is mandatory for all cognizable offences"
 */
const HELD_POINTS: Record<string, readonly number[]> = { arrest: [3], fir: [1, 2] };

/** The points to show in the pop-up for one topic. */
export function shownPoints(topic: { id: string; points: string[] }): string[] {
  const held = HELD_POINTS[topic.id] ?? [];
  return topic.points.filter((_, i) => !held.includes(i));
}

/**
 * The points for the Officer card. It is held up to the officer, so the line on
 * when police may first check the facts (fir 6) stays in the Rights tab only.
 */
export function officerPoints(topic: { id: string; points: string[] }): string[] {
  return shownPoints(topic).filter((p) => topic.id !== 'fir' || p !== topic.points[6]);
}

export type GuideTopic = { id: string; title: string; law: string; points: string[] };

/** The Rights tab topic that covers a Women's Shield situation. No entry = ask DHARA. */
const GUIDE_TOPIC: Record<string, string> = {
  police_wont_file: 'fir',
  violence_at_home: 'domestic-violence',
  thrown_out_of_home: 'domestic-violence',
  harassment_at_work: 'women-safety',
  after_assault: 'women-safety',
  woman_arrested: 'arrest',
};

export function guideTopicFor(scenario: string): string | null {
  return GUIDE_TOPIC[scenario] ?? null;
}
