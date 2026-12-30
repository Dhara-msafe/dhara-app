// ME-08 (QA report, 30 Dec 2026): the bookmark on an answer in Ask follows the
// Saved answers list. It used to stay on, and disabled, after the saved answer
// was deleted, so the answer could not be saved again.

type Marked = { id: string; role: string; content: string; saved?: boolean };

/** The question an answer belongs to: the last user message before it. */
export function questionFor(messages: readonly Marked[], id: string): string {
  const idx = messages.findIndex((m) => m.id === id);
  for (let i = idx - 1; i >= 0; i--) if (messages[i].role === 'user') return messages[i].content;
  return '';
}

/** Messages with `saved` set from the list; the same array if nothing changed. */
export function withSavedMarks<T extends Marked>(
  messages: T[],
  savedItems: readonly { question: string; answer: string }[],
): T[] {
  let changed = false;
  const next = messages.map((m) => {
    if (m.role !== 'assistant') return m;
    const q = questionFor(messages, m.id);
    const saved = !!m.content.trim() && savedItems.some((s) => s.answer === m.content && s.question === q);
    if (saved === !!m.saved) return m;
    changed = true;
    return { ...m, saved };
  });
  return changed ? next : messages;
}
