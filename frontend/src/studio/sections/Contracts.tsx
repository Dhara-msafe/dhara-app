import React, { useState } from 'react';
import type { MatterCtx } from '../useMatter';
import type { Contract, Finding, StudioDoc } from '../api';
import { Btn, Card, Choice, Field, Notice, P, Pill, Quote, Row, Tick } from '../ui';

const PARTIES = [{ value: 'supplier', label: 'The supplier' }, { value: 'buyer', label: 'The buyer' }] as const;
const RESULT = { found: 'Clause found', missing: 'Clause not found', cannot_say: 'Cannot say yet' } as const;
const DECIDED: Record<string, string> = { accept: 'Accepted', reject: 'Rejected', revise: 'Reworded', reopen: 'Opened again' };

export function Contracts({ ctx }: { ctx: MatterCtx }) {
  const docs = ctx.matter.documents.filter((d) => d.kind === 'contract' && d.included && d.status !== 'unreadable');
  return (
    <>
      <Notice tone="warn">These are starter questions, not legal advice. No Indian lawyer has approved the suggested wording yet. Read every clause yourself.</Notice>
      {!docs.length ? <Notice>Add a contract in Documents first, with the type “Contract”.</Notice> : null}
      {docs.map((d) => <ContractDoc key={d.id} ctx={ctx} doc={d} review={ctx.matter.contracts.find((c) => c.doc_id === d.id)} />)}
    </>
  );
}

function ContractDoc({ ctx, doc, review }: { ctx: MatterCtx; doc: StudioDoc; review?: Contract }) {
  const { matter, act, busy } = ctx;
  const own = matter.is_owner;
  const [party, setParty] = useState<'supplier' | 'buyer' | null>(review?.party ?? null);
  const [whole, setWhole] = useState(review?.schedules_read ?? false);
  return (
    <>
      <Card title={`${doc.label} ${doc.title}`} right={!review ? undefined : review.stale ? <Pill tone="bad">Out of date</Pill> : review.reviewed ? <Pill tone="good">Reviewed</Pill> : <Pill tone="warn">{review.open} open</Pill>}>
        {review?.stale ? <Notice tone="warn">The contract or the matter changed. Run the review again.</Notice> : null}
        {review?.reviewed ? <P>Reviewed by {review.reviewed_by}.</P> : null}
        {own ? (
          <>
            <Choice label="Your client is" options={PARTIES} value={party} onChange={setParty} />
            <Tick label="Every page, schedule and annexure of this contract is in this document." value={whole} onChange={setWhole} />
            <P muted>Without this, DHARA will not say that a clause is missing.</P>
            <Btn title={review ? 'Run it again' : 'Run the review'} busy={busy} disabled={!party} testID="studio-run-contract"
              onPress={() => act('POST', `/contracts/${doc.id}/run`, { party, schedules_read: whole })} />
            {review ? <P muted>Running it again clears the decisions below.</P> : null}
          </>
        ) : null}
      </Card>
      {review?.findings.map((f) => <Point key={f.id} ctx={ctx} docId={doc.id} finding={f} locked={review.stale || !own} />)}
      {review && own && !review.stale && !review.reviewed ? (
        <Btn title="I have reviewed every point" busy={busy} disabled={review.open > 0} onPress={() => act('POST', `/contracts/${doc.id}/review`)} />
      ) : null}
    </>
  );
}

function Point({ ctx, docId, finding: f, locked }: { ctx: MatterCtx; docId: string; finding: Finding; locked: boolean }) {
  const [mode, setMode] = useState<'reject' | 'revise' | null>(null);
  const [reason, setReason] = useState('');
  const [text, setText] = useState(f.proposal);
  const decide = async (action: string) => {
    if (await ctx.act('POST', `/contracts/${docId}/findings/${f.id}`, { action, reason, text: action === 'revise' ? text : '' })) { setMode(null); setReason(''); }
  };
  const d = f.decision;
  return (
    <Card title={f.name} right={<Pill tone={f.severity === 'high' ? 'bad' : f.severity === 'medium' ? 'warn' : 'plain'}>{f.severity === 'high' ? 'High' : f.severity === 'medium' ? 'Medium' : 'Low'} importance</Pill>} testID="studio-finding">
      <P bold>{RESULT[f.result]}</P>
      {f.result === 'cannot_say' ? <P muted>The words were not found, but the document may be incomplete. Confirm that every page is here and run it again.</P> : null}
      {f.passages.map((p) => <Quote key={p.n} where={`Paragraph ${p.n}, page ${p.page}`}>{p.text}</Quote>)}
      <P>{f.question}</P>
      {d ? <Notice tone="info">{DECIDED[d.action]} by {d.by_name}.{d.reason ? ` ${d.reason}` : ''}</Notice> : null}
      <P muted>{d?.text ? 'Wording chosen' : 'Suggested wording'}</P>
      <Quote>{d?.text || f.proposal}</Quote>
      {!locked && f.result !== 'cannot_say' ? d ? <Row><Btn kind="link" title="Change the decision" busy={ctx.busy} label={`Change the decision on ${f.name}`} onPress={() => decide('reopen')} /></Row> : (
        <Row>
          <Btn kind="plain" title="Use this wording" busy={ctx.busy} label={`Use this wording for ${f.name}`} onPress={() => decide('accept')} />
          <Btn kind="plain" title="Reword" label={`Reword ${f.name}`} onPress={() => setMode(mode === 'revise' ? null : 'revise')} />
          <Btn kind="plain" title="Reject" label={`Reject ${f.name}`} onPress={() => setMode(mode === 'reject' ? null : 'reject')} />
        </Row>
      ) : null}
      {mode && !d ? (
        <>
          {mode === 'revise' ? <Field label="Your wording" multiline value={text} onChangeText={setText} maxLength={4000} /> : null}
          <Field label="Reason" value={reason} onChangeText={setReason} maxLength={1000} />
          <Btn title="Save the decision" busy={ctx.busy} disabled={reason.trim().length < 3} onPress={() => decide(mode)} />
        </>
      ) : null}
      {f.history.length > 1 ? <P muted>Earlier: {f.history.slice(0, -1).map((h) => `${DECIDED[h.action]} by ${h.by_name}`).join('; ')}</P> : null}
    </Card>
  );
}
