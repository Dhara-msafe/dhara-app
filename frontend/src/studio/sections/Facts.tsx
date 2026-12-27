import React, { useState } from 'react';
import type { MatterCtx } from '../useMatter';
import { studio, type Conflict, type Fact } from '../api';
import { longDate } from '../dates';
import { FACT } from '../labels';
import { confirm } from '../confirm';
import { SourcePicker } from '../passages';
import { Btn, Card, Choice, Field, Notice, P, Pill, Quote, Row } from '../ui';

interface Suggestion { doc_id: string; doc_title: string; passage: number; page: number; text: string }

export function Facts({ ctx }: { ctx: MatterCtx }) {
  const { matter, act, run, busy } = ctx;
  const own = matter.is_owner;
  const [adding, setAdding] = useState(false);
  const [found, setFound] = useState<Suggestion[] | null>(null);
  const look = async () => {
    const r = await run((token) => studio<Suggestion[]>(token, 'GET', `/matters/${matter.id}/suggestions/facts`));
    if (r) setFound(r);
  };
  const take = async (s: Suggestion) => {
    if (await act('POST', '/facts', { text: s.text, doc_id: s.doc_id, passage: s.passage })) setFound((all) => (all || []).filter((x) => x !== s));
  };

  return (
    <>
      {own ? (
        <Card title="Add facts">
          <Row>
            <Btn title="Find dates and amounts" busy={busy} onPress={look} testID="studio-find-facts" />
            <Btn kind="plain" title={adding ? 'Close' : 'Write a fact'} onPress={() => setAdding(!adding)} />
          </Row>
          {adding ? <FactForm ctx={ctx} onDone={() => setAdding(false)} /> : null}
          {found && !found.length ? <P muted>No other sentence with a date or an amount was found. Read the documents yourself too.</P> : null}
          {found?.length ? <P muted>These sentences have a date or an amount. Add the ones that matter. Nothing is a checked fact until you check it.</P> : null}
          {(found || []).slice(0, 30).map((s) => (
            <React.Fragment key={`${s.doc_id}-${s.passage}-${s.text}`}>
              <Quote where={`${s.doc_title}, page ${s.page}`}>{s.text}</Quote>
              <Row><Btn kind="plain" title="Add as a fact" label={`Add as a fact: ${s.text}`} busy={busy} onPress={() => take(s)} /></Row>
            </React.Fragment>
          ))}
        </Card>
      ) : null}

      {matter.conflicts.map((c) => <Clash key={c.topic} ctx={ctx} clash={c} />)}

      {matter.facts.length === 0 ? <Notice>No facts yet.</Notice> : null}
      {matter.facts.map((f) => <FactCard key={f.id} ctx={ctx} fact={f} />)}

      {matter.chronology.length ? (
        <Card title="Dates in order">
          {matter.chronology.map((r, i) => (
            <React.Fragment key={`${r.fact_id}-${r.date}-${i}`}>
              <Row>
                <P bold>{longDate(r.date) || r.date}</P>
                <Pill tone={FACT[r.state].tone}>{FACT[r.state].label}</Pill>
                {r.disputed ? <Pill tone="warn">Records disagree</Pill> : null}
                {r.when === 'future' ? <Pill tone="info">Still to come</Pill> : null}
              </Row>
              <P>{r.text}</P>
              <P muted>{r.source}</P>
            </React.Fragment>
          ))}
        </Card>
      ) : null}
    </>
  );
}

function FactForm({ ctx, fact, onDone }: { ctx: MatterCtx; fact?: Fact; onDone: () => void }) {
  const { matter, act, busy, token } = ctx;
  const [text, setText] = useState(fact?.text || '');
  const [topic, setTopic] = useState(fact?.topic || '');
  const [src, setSrc] = useState({ doc: fact?.doc_id ?? null, passage: fact?.passage ?? null });
  const save = async () => {
    const body = { text, topic: topic || null, doc_id: src.doc, passage: src.passage };
    if (await act(fact ? 'PUT' : 'POST', fact ? `/facts/${fact.id}` : '/facts', body)) onDone();
  };
  return (
    <>
      <Field label="The fact" multiline value={text} onChangeText={setText} maxLength={2000} />
      <Field label="Point it is about, if records may disagree" value={topic} onChangeText={setTopic} maxLength={120}
        hint="Give two facts the same point, such as “Date of notice”, to compare them." />
      <SourcePicker token={token} matterId={matter.id} docs={matter.documents.filter((d) => d.included && d.status !== 'unreadable')}
        docId={src.doc} passage={src.passage} none="Client's account only" onChange={(doc, p) => setSrc({ doc, passage: p?.n ?? null })} />
      <Btn title="Save the fact" busy={busy} disabled={text.trim().length < 3 || (!!src.doc && !src.passage)} onPress={save} testID="studio-save-fact" />
    </>
  );
}

function FactCard({ ctx, fact }: { ctx: MatterCtx; fact: Fact }) {
  const { matter, act, busy } = ctx;
  const [editing, setEditing] = useState(false);
  const doc = matter.documents.find((d) => d.id === fact.doc_id);
  const state = FACT[fact.state];
  return (
    <Card testID="studio-fact">
      <Row><Pill tone={state.tone}>{state.label}</Pill>{fact.topic ? <Pill>{fact.topic}</Pill> : null}</Row>
      <P bold>{fact.text}</P>
      {doc ? <Quote where={`${doc.label} ${doc.title}, page ${fact.page}, paragraph ${fact.passage}`}>{fact.quote}</Quote> : null}
      {fact.state === 'mismatch' ? <Notice tone="bad">The source does not say {fact.missing.join(', ')}. Correct the fact, or choose another paragraph.</Notice> : null}
      {fact.state === 'source_changed' ? <Notice tone="bad">This document has a new version, and this paragraph is no longer in it. Edit the fact and choose the paragraph again.</Notice> : null}
      {fact.state === 'checked' && fact.checked_by ? <P muted>Checked by {fact.checked_by}.</P> : null}
      {matter.is_owner ? (
        <Row>
          {fact.state === 'unchecked' ? <Btn title="The source supports this" busy={busy} label={`The source supports this: ${fact.text}`} onPress={() => act('POST', `/facts/${fact.id}/check`)} /> : null}
          <Btn kind="link" title={editing ? 'Close' : 'Edit'} onPress={() => setEditing(!editing)} />
          <Btn kind="danger" title="Delete" busy={busy} label={`Delete the fact: ${fact.text}`}
            onPress={() => confirm('Delete this fact?', fact.text, 'Delete', () => act('DELETE', `/facts/${fact.id}`))} />
        </Row>
      ) : null}
      {editing ? <FactForm ctx={ctx} fact={fact} onDone={() => setEditing(false)} /> : null}
    </Card>
  );
}

function Clash({ ctx, clash }: { ctx: MatterCtx; clash: Conflict }) {
  const { matter, act, busy } = ctx;
  const [pick, setPick] = useState<string>(clash.position?.fact_id ?? '');
  const [reason, setReason] = useState('');
  const facts = clash.fact_ids.map((id) => matter.facts.find((f) => f.id === id)).filter((f): f is Fact => !!f);
  const options = [...facts.map((f) => ({ value: f.id, label: f.text })), { value: '', label: 'Leave it open' }];
  const chosen = clash.position && (facts.find((f) => f.id === clash.position?.fact_id)?.text ?? 'Left open');
  return (
    <Card title={`Records disagree: ${clash.topic}`} right={clash.position ? <Pill tone="info">Position recorded</Pill> : <Pill tone="warn">No position yet</Pill>}>
      {facts.map((f) => <P key={f.id}>• {f.text}</P>)}
      {clash.withdrawn ? <Notice tone="warn">The records changed after a position was taken, so that position no longer counts.</Notice> : null}
      {clash.position ? <><P>{clash.position.by_name} works from: {chosen}</P><P>Reason: {clash.position.reason}</P></> : null}
      {matter.is_owner ? (
        <>
          <Choice label="Which one does this file work from?" options={options} value={pick} onChange={setPick} />
          <Field label="Reason" value={reason} onChangeText={setReason} maxLength={1000} />
          <Btn title="Record this position" busy={busy} disabled={reason.trim().length < 3}
            onPress={async () => { if (await act('POST', '/positions', { topic: clash.topic, fact_id: pick || null, reason })) setReason(''); }} />
          <P muted>Both records stay in the file. This only says which one you work from.</P>
        </>
      ) : null}
    </Card>
  );
}
