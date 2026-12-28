import React, { useState } from 'react';
import type { MatterCtx } from '../useMatter';
import { downloadZip, type Handover } from '../api';
import { longDate } from '../dates';
import { HANDOVER } from '../labels';
import { confirm } from '../confirm';
import { Btn, Card, Choice, DateField, Field, Notice, P, Pill, Row, Tick } from '../ui';

const HOW = [{ value: 'in_writing', label: 'In writing' }, { value: 'in_person', label: 'In person' }, { value: 'by_phone', label: 'By phone' }] as const;

export function HandoverPacks({ ctx }: { ctx: MatterCtx }) {
  const [adding, setAdding] = useState(false);
  if (!ctx.matter.is_owner) return <Notice>Only the advocate who owns this matter can hand over records.</Notice>;
  return (
    <>
      <Notice>DHARA sends nothing. It makes a file with only the records your client agreed to, with their originals. You give it to the other person yourself.</Notice>
      <Row><Btn title={adding ? 'Close' : 'New handover'} kind={adding ? 'plain' : 'main'} onPress={() => setAdding(!adding)} testID="studio-new-handover" /></Row>
      {adding ? <Card title="New handover"><HandoverForm ctx={ctx} onDone={() => setAdding(false)} /></Card> : null}
      {[...ctx.matter.handovers].reverse().map((h) => <Pack key={h.id} ctx={ctx} h={h} />)}
    </>
  );
}

function HandoverForm({ ctx, h, onDone }: { ctx: MatterCtx; h?: Handover; onDone: () => void }) {
  const { matter, act, busy } = ctx;
  const [ids, setIds] = useState<string[]>(h?.doc_ids ?? []);
  const [memo, setMemo] = useState(h?.include_memo ?? false);
  const [recipient, setRecipient] = useState(h?.recipient ?? '');
  const [purpose, setPurpose] = useState(h?.purpose ?? '');
  const [ends, setEnds] = useState<string | null | undefined>(h?.ends_on ?? null);
  const docs = matter.documents.filter((d) => d.included && d.status !== 'unreadable');
  return (
    <>
      <P bold>Which records?</P>
      {!docs.length ? <P muted>There are no readable documents in this matter yet.</P> : null}
      {docs.map((d) => <Tick key={d.id} label={`${d.label} ${d.title}`} value={ids.includes(d.id)} onChange={(on) => setIds(on ? [...ids, d.id] : ids.filter((x) => x !== d.id))} />)}
      {matter.draft ? <Tick label="Also include the memorandum" value={memo} onChange={setMemo} /> : null}
      <Field label="Who receives them?" value={recipient} onChangeText={setRecipient} maxLength={200} />
      <Field label="What for?" value={purpose} onChangeText={setPurpose} maxLength={500} />
      <DateField label="Last day to make this file" value={ends} onChange={setEnds} />
      {h?.consent ? <Notice tone="warn">Any change here means you must ask for consent again.</Notice> : null}
      <Btn title="Save" label="Save the handover" busy={busy} disabled={!ids.length || recipient.trim().length < 2 || purpose.trim().length < 3 || !ends}
        onPress={async () => {
          const body = { doc_ids: ids, include_memo: memo, recipient, purpose, ends_on: ends };
          if (await act(h ? 'PUT' : 'POST', h ? `/handovers/${h.id}` : '/handovers', body)) onDone();
        }} />
    </>
  );
}

function Pack({ ctx, h }: { ctx: MatterCtx; h: Handover }) {
  const { matter, act, run, busy } = ctx;
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [how, setHow] = useState<'in_writing' | 'in_person' | 'by_phone' | null>(null);
  const state = HANDOVER[h.state];
  const live = h.state !== 'revoked';
  return (
    <Card title={`For ${h.recipient}`} right={<Pill tone={state.tone}>{state.label}</Pill>} testID="studio-handover">
      <P>{h.purpose}. Until {longDate(h.ends_on)}.</P>
      {h.doc_ids.map((id) => { const d = matter.documents.find((x) => x.id === id); return d ? <P key={id}>• {d.label} {d.title}</P> : null; })}
      {h.include_memo ? <P>• Memorandum</P> : null}
      {h.consent ? <P muted>Consent recorded: {h.consent.by_name}, {HOW.find((x) => x.value === h.consent?.how)?.label.toLowerCase()}, {longDate(h.consent.at)}.</P> : null}
      {h.state === 'needs_consent' || h.state === 'consent_cleared' ? (
        <>
          <Field label="Who owns these records and agreed?" value={name} onChangeText={setName} maxLength={200} />
          <Choice label="How did they agree?" options={HOW} value={how} onChange={setHow} />
          <Btn title="Record the consent" busy={busy} disabled={name.trim().length < 2 || !how}
            onPress={async () => { if (await act('POST', `/handovers/${h.id}/consent`, { by_name: name, how })) { setName(''); setHow(null); } }} />
        </>
      ) : null}
      {h.state === 'ready' ? <Btn title="Download the handover file" busy={busy} onPress={() => run((token) => downloadZip(token, `/matters/${matter.id}/handovers/${h.id}/download`, `DHARA_handover_${h.id.slice(0, 8)}.zip`))} /> : null}
      {live ? (
        <Row>
          <Btn kind="link" title={editing ? 'Close' : 'Edit'} label={`${editing ? 'Close' : 'Edit'} the handover for ${h.recipient}`} onPress={() => setEditing(!editing)} />
          <Btn kind="danger" title="Stop this handover" busy={busy}
            onPress={() => confirm('Stop this handover?', 'No new file can be made. A file you already gave someone stays with them.', 'Stop', () => act('POST', `/handovers/${h.id}/revoke`))} />
        </Row>
      ) : null}
      {editing && live ? <HandoverForm ctx={ctx} h={h} onDone={() => setEditing(false)} /> : null}
    </Card>
  );
}
