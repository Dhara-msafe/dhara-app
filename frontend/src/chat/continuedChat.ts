// "Continue this chat" (30 Dec 2026): the old chat's screen has already loaded
// the messages, so it hands them to Ask instead of making Ask load them again.
// Held in memory for that one step only.

export type ContinuedMessage = { id: string; role: 'user' | 'assistant'; content: string; mode: 'basic' | 'pro' };
export type ContinuedChat = { id: string; messages: ContinuedMessage[] };

let waiting: ContinuedChat | null = null;

/** Server messages → what Ask shows. Failed answers were saved empty, so they
 * are left out. Old answers keep only the short name of each source, not its
 * text, so source cards are left out too rather than shown empty. */
export function shownMessages(rows: any[]): ContinuedMessage[] {
  return (Array.isArray(rows) ? rows : [])
    .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ id: m.id, role: m.role, content: m.content, mode: m.mode === 'pro' ? 'pro' : 'basic' }));
}

export function continueInAsk(id: string, rows: any[]): void {
  waiting = { id, messages: shownMessages(rows) };
}

export function takeContinuedChat(): ContinuedChat | null {
  const chat = waiting;
  waiting = null;
  return chat;
}
