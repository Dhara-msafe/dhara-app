/** The text of one document, paragraph by paragraph: to read, or to choose from. */
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { theme } from '@/src/theme';
import { studio, type Passage, type StudioDoc } from './api';
import { Btn, Choice, Field, Loading, Notice, P } from './ui';

const PAGE = 30;

export function usePassages(token: string | null, matterId: string, doc: StudioDoc | undefined) {
  const [items, setItems] = useState<Passage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [id, version] = [doc?.id, doc?.version];
  useEffect(() => {
    let live = true;
    setItems(null); setError(null);
    if (!token || !id) return;
    studio<{ passages: Passage[] }>(token, 'GET', `/matters/${matterId}/documents/${id}/passages`)
      .then((r) => { if (live) setItems(r.passages); })
      .catch((e) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [token, matterId, id, version]);
  return { items, error };
}

export function PassageList({ token, matterId, doc, chosen, onChoose, render }: {
  token: string | null; matterId: string; doc: StudioDoc; chosen?: number | null; onChoose?: (p: Passage) => void;
  render?: (p: Passage) => React.ReactNode;
}) {
  const { items, error } = usePassages(token, matterId, doc);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (items || []).filter((p) => !q || p.text.toLowerCase().includes(q));
  }, [items, query]);

  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!items) return <Loading />;
  if (!items.length) return <Notice tone="warn">No text could be read from this document.</Notice>;
  return (
    <View style={{ gap: 10 }}>
      <Field label="Find in this document" value={query} onChangeText={(t) => { setQuery(t); setShown(PAGE); }} placeholder="A word, name or date" />
      {found.length === 0 ? <P muted>No paragraph has those words.</P> : null}
      {found.slice(0, shown).map((p) => {
        const on = chosen === p.n;
        const body = (
          <>
            <Text style={s.where}>Paragraph {p.n}, page {p.page}</Text>
            <Text style={s.text} selectable={!onChoose}>{p.text}</Text>
          </>
        );
        return onChoose ? (
          <Pressable key={p.n} style={[s.passage, on && s.on]} onPress={() => onChoose(p)} accessibilityRole="radio"
            accessibilityLabel={`Paragraph ${p.n}, page ${p.page}. ${p.text}`} accessibilityState={{ checked: on }} aria-checked={on}>{body}</Pressable>
        ) : <View key={p.n} style={s.passage}>{body}{render?.(p)}</View>;
      })}
      {found.length > shown ? <Btn kind="plain" title={`Show more (${found.length - shown} left)`} onPress={() => setShown(shown + PAGE)} /> : null}
    </View>
  );
}

/** Choose a document, then a paragraph in it. */
export function SourcePicker({ token, matterId, docs, docId, passage, onChange, label = 'Source document', none }: {
  token: string | null; matterId: string; docs: StudioDoc[]; docId: string | null; passage: number | null; label?: string; none?: string;
  onChange: (docId: string | null, p: Passage | null) => void;
}) {
  const doc = docs.find((d) => d.id === docId);
  const options = [...(none ? [{ value: '', label: none }] : []), ...docs.map((d) => ({ value: d.id, label: `${d.label} ${d.title}` }))];
  return (
    <View style={{ gap: 12 }}>
      <Choice label={label} options={options} value={docId ?? ''} onChange={(v) => onChange(v || null, null)} />
      {doc ? <><P bold>Choose the paragraph</P><PassageList token={token} matterId={matterId} doc={doc} chosen={passage} onChoose={(p) => onChange(doc.id, p)} /></> : null}
    </View>
  );
}

const s = StyleSheet.create({
  passage: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: 10, padding: 12, gap: 6, backgroundColor: theme.colors.surface },
  on: { borderColor: theme.colors.navy, borderWidth: 2, backgroundColor: theme.colors.navySoft },
  where: { fontFamily: theme.fonts.bodyMedium, fontSize: 12, color: theme.colors.muted },
  text: { fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 22, color: theme.colors.ink },
});
