import React, { useState } from 'react';
import type { MatterCtx } from '../useMatter';
import type { Annotation, NoteLabel, Passage, StudioDoc } from '../api';
import { NOTE_LABELS } from '../labels';
import { PassageList } from '../passages';
import { Btn, Card, Choice, Field, Notice, P, Pill, Quote, Row, Tick } from '../ui';

export function Judgments({ ctx }: { ctx: MatterCtx }) {
  const { matter, act, busy, token } = ctx;
  const docs = matter.documents.filter((d) => d.kind === 'judgment' && d.included && d.status !== 'unreadable');
  const [docId, setDocId] = useState<string | null>(docs[0]?.id ?? null);
  const [only, setOnly] = useState<NoteLabel | 'all'>('all');
  const doc = docs.find((d) => d.id === docId);
  const mine = matter.annotations.filter((a) => a.doc_id === docId);
  const current = mine.filter((a) => !a.stale);
  const lost = mine.filter((a) => a.stale);
  const label = (a: Annotation) => NOTE_LABELS.find((l) => l.value === a.label)?.label;
  const listed = current.filter((a) => only === 'all' || a.label === only).sort((a, b) => a.passage - b.passage);

  if (!docs.length) return <Notice>Add a judgment in Documents first, with the type “Judgment”.</Notice>;
  return (
    <>
      <P>Mark what each paragraph does. A party's argument is not the court's holding.</P>
      {docs.length > 1 ? <Choice label="Judgment" options={docs.map((d) => ({ value: d.id, label: `${d.label} ${d.title}` }))} value={docId} onChange={setDocId} /> : null}
      <Card title="Your notes">
        <Choice options={[{ value: 'all' as const, label: 'All' }, ...NOTE_LABELS]} value={only} onChange={setOnly} />
        {!listed.length ? <P muted>Nothing marked yet.</P> : null}
        {listed.map((a) => (
          <React.Fragment key={a.id}>
            <Row>{label(a) ? <Pill tone="info">{label(a)}</Pill> : null}{a.bookmark ? <Pill tone="warn">Bookmark</Pill> : null}</Row>
            <Quote where={`Paragraph ${a.passage}, page ${a.page}`}>{a.quote}</Quote>
            {a.note ? <P>{a.note}</P> : null}
          </React.Fragment>
        ))}
        {lost.length ? <Notice tone="warn">These notes are about paragraphs that are not in the current version. They are kept with the words they were written on.</Notice> : null}
        {lost.map((a) => (
          <React.Fragment key={a.id}>
            <Quote where="From an earlier version">{a.quote}</Quote>
            {a.note ? <P>{a.note}</P> : null}
            {matter.is_owner ? <Row><Btn kind="danger" title="Delete this note" busy={busy} onPress={() => act('DELETE', `/annotations/${a.id}`)} /></Row> : null}
          </React.Fragment>
        ))}
      </Card>
      {doc ? (
        <Card title={doc.title}>
          <PassageList key={doc.id} token={token} matterId={matter.id} doc={doc}
            render={(p) => <Mark key={p.n} ctx={ctx} doc={doc} p={p} note={current.find((a) => a.passage === p.n)} />} />
        </Card>
      ) : null}
    </>
  );
}

function Mark({ ctx, doc, p, note }: { ctx: MatterCtx; doc: StudioDoc; p: Passage; note?: Annotation }) {
  const { act, busy, matter } = ctx;
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState<NoteLabel | null>(note?.label ?? null);
  const [text, setText] = useState(note?.note ?? '');
  const [bookmark, setBookmark] = useState(note?.bookmark ?? false);
  const save = async () => { if (await act('PUT', '/annotations', { doc_id: doc.id, passage: p.n, label, note: text, bookmark })) setOpen(false); };
  const shown = NOTE_LABELS.find((l) => l.value === note?.label)?.label;
  return (
    <>
      <Row>
        {shown ? <Pill tone="info">{shown}</Pill> : null}{note?.bookmark ? <Pill tone="warn">Bookmark</Pill> : null}
        {matter.is_owner ? <Btn kind="link" title={open ? 'Close' : note ? 'Change the note' : 'Mark'} label={`${open ? 'Close' : 'Mark'} paragraph ${p.n}`} onPress={() => setOpen(!open)} /> : null}
      </Row>
      {open ? (
        <>
          <Choice label="This paragraph is" options={[...NOTE_LABELS, { value: '' as any, label: 'No label' }]} value={label ?? ('' as any)} onChange={(v) => setLabel(v || null)} />
          <Field label="Your note" multiline value={text} onChangeText={setText} maxLength={4000} />
          <Tick label="Bookmark" value={bookmark} onChange={setBookmark} />
          <Btn title="Save" label={`Save the note on paragraph ${p.n}`} busy={busy} onPress={save} />
        </>
      ) : null}
    </>
  );
}
