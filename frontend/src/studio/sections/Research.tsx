import React, { useState } from 'react';
import { openStaticPage } from '@/src/outbound';
import type { MatterCtx } from '../useMatter';
import { studio, type Authority, type Matter, type SearchHit, type SearchRun } from '../api';
import { CHECKS, CHECK_VALUES } from '../labels';
import { confirm } from '../confirm';
import { Btn, Card, Choice, Field, Notice, P, Pill, Quote, Row } from '../ui';

const STANCE = [{ value: 'for', label: 'Helps the client' }, { value: 'against', label: 'Against the client' }] as const;
const AUTHORITY_KINDS = [{ value: 'judgment', label: 'Judgment' }, { value: 'statute', label: 'Act or rule' }, { value: 'other', label: 'Other' }] as const;

export function Research({ ctx }: { ctx: MatterCtx }) {
  const { matter, act, busy } = ctx;
  const own = matter.is_owner;
  const r = matter.research;
  const [issues, setIssues] = useState(r.issues.map((i) => i.text).join('\n'));
  const [scope, setScope] = useState(r.scope_note);
  const [gaps, setGaps] = useState(r.gaps_note);
  const [saved, setSaved] = useState(false);
  const [adding, setAdding] = useState(false);
  const save = async () => {
    if (await act('PUT', '/research', { issues: issues.split('\n'), scope_note: scope, gaps_note: gaps })) setSaved(true);
  };
  return (
    <>
      <Card title="Legal issues">
        <Field label="One issue on each line" multiline value={issues} editable={own} onChangeText={(t) => { setIssues(t); setSaved(false); }} />
        <Field label="What was searched, and what was not" multiline value={scope} editable={own} onChangeText={(t) => { setScope(t); setSaved(false); }} maxLength={4000}
          placeholder="Example: Central Acts searched in DHARA. High Court judgments not searched." />
        <Field label="What is still open" multiline value={gaps} editable={own} onChangeText={(t) => { setGaps(t); setSaved(false); }} maxLength={4000} />
        {own ? <Btn title="Save" busy={busy} onPress={save} testID="studio-save-research" label="Save the research record" /> : null}
        {saved ? <Notice tone="good">Saved.</Notice> : null}
      </Card>
      {own ? <Search ctx={ctx} /> : null}
      {r.runs.length ? (
        <Card title="Searches so far">
          {[...r.runs].reverse().slice(0, 10).map((x) => <P key={x.id}>“{x.query}”: {outcome(x)}</P>)}
        </Card>
      ) : null}
      {own ? (
        <Card title="Add an authority yourself">
          <P muted>Use this for a judgment or a rule you found elsewhere.</P>
          <Row><Btn kind="plain" title={adding ? 'Close' : 'Add an authority'} onPress={() => setAdding(!adding)} /></Row>
          {adding ? <AuthorityForm ctx={ctx} onDone={() => setAdding(false)} /> : null}
        </Card>
      ) : null}
      {r.authorities.map((a) => <AuthorityCard key={a.id} ctx={ctx} a={a} />)}
    </>
  );
}

function outcome(x: SearchRun): string {
  if (x.outcome === 'error') return 'the search did not work. This is not an empty result.';
  if (x.outcome === 'empty') return 'nothing found.';
  return `${x.count} found.`;
}

function Search({ ctx }: { ctx: MatterCtx }) {
  const { matter, run, show, busy } = ctx;
  const [query, setQuery] = useState('');
  const [last, setLast] = useState<{ run: SearchRun; results: SearchHit[] } | null>(null);
  const [keeping, setKeeping] = useState<number | null>(null);
  const search = async () => {
    setKeeping(null);
    const out = await run((token, rev) => studio<{ matter: Matter; run: SearchRun; results: SearchHit[] }>(
      token, 'POST', `/matters/${matter.id}/research/search`, { query }, rev));
    if (out) { show(out.matter); setLast(out); }
  };
  return (
    <Card title="Search DHARA's law library">
      <Field label="Words, or a section and Act" value={query} onChangeText={setQuery} maxLength={500} onSubmitEditing={() => query.trim().length > 2 && search()} />
      <Btn title="Search" busy={busy} disabled={query.trim().length < 3} onPress={search} testID="studio-search" />
      <P muted>The library holds Acts and sections. For Supreme Court judgments, use Ask the judgments on the matter page.</P>
      {last?.run.outcome === 'error' ? <Notice tone="bad">The search did not work. This does not mean that there is no law on this. Try again.</Notice> : null}
      {last?.run.outcome === 'empty' ? <Notice tone="warn">Nothing was found for these words. That does not mean there is no law or remedy. Searched: {last.run.searched.join(', ')}.</Notice> : null}
      {last?.results.map((h, i) => (
        <React.Fragment key={`${last.run.id}-${i}`}>
          <Quote where={`${h.act_name}, section ${h.section}${h.heading ? `. ${h.heading}` : ''}`}>{h.text || 'The text of this section is not in the library.'}</Quote>
          {h.warning ? <Notice tone="bad">{h.warning}</Notice> : null}
          {h.date_warning ? <Notice tone="warn">{h.date_warning}</Notice> : null}
          <Row>
            <Btn kind="plain" title={keeping === i ? 'Close' : 'Use this section'} onPress={() => setKeeping(keeping === i ? null : i)} />
            {h.source_url ? <Btn kind="link" title="Open the source" onPress={() => openStaticPage(h.source_url)} /> : null}
          </Row>
          {keeping === i ? <AuthorityForm ctx={ctx} hit={h} onDone={() => setKeeping(null)} /> : null}
        </React.Fragment>
      ))}
    </Card>
  );
}

function AuthorityForm({ ctx, hit, onDone }: { ctx: MatterCtx; hit?: SearchHit; onDone: () => void }) {
  const [kind, setKind] = useState<'judgment' | 'statute' | 'other'>(hit ? 'statute' : 'judgment');
  const [citation, setCitation] = useState(hit ? `${hit.act_name}, section ${hit.section}` : '');
  const [proposition, setProposition] = useState('');
  const [stance, setStance] = useState<'for' | 'against'>('for');
  const [quote, setQuote] = useState(hit?.text || '');
  const [url, setUrl] = useState('');
  const save = async () => {
    const source_url = (hit?.source_url || url).trim() || null;
    if (await ctx.act('POST', '/authorities', { kind, citation, proposition, stance, quote, source_url, act_name: hit?.act_name ?? null })) onDone();
  };
  return (
    <>
      {!hit ? (
        <>
          <Choice label="Type" options={AUTHORITY_KINDS} value={kind} onChange={setKind} />
          <Field label="Citation" value={citation} onChangeText={setCitation} maxLength={400} />
          <Field label="Exact words relied on" multiline value={quote} onChangeText={setQuote} maxLength={6000} />
          <Field label="Link to the source" value={url} onChangeText={setUrl} autoCapitalize="none" keyboardType="url" placeholder="https://" maxLength={500} />
        </>
      ) : null}
      <Field label="What point does it support or weaken?" multiline value={proposition} onChangeText={setProposition} maxLength={2000} />
      <Choice options={STANCE} value={stance} onChange={setStance} />
      <Btn title="Add to the research record" busy={ctx.busy} disabled={citation.trim().length < 3 || proposition.trim().length < 3} onPress={save} testID="studio-add-authority" />
    </>
  );
}

function AuthorityCard({ ctx, a }: { ctx: MatterCtx; a: Authority }) {
  const { matter, act, busy } = ctx;
  const [open, setOpen] = useState(false);
  const yes = CHECKS.filter((c) => a.checks[c.key] === 'yes').length;
  const no = CHECKS.some((c) => a.checks[c.key] === 'no');
  return (
    <Card title={a.citation} right={<Pill tone={no ? 'bad' : yes === CHECKS.length ? 'good' : 'warn'}>{yes} of {CHECKS.length} checks done</Pill>}>
      <Row><Pill tone={a.stance === 'for' ? 'info' : 'warn'}>{a.stance === 'for' ? 'Helps the client' : 'Against the client'}</Pill></Row>
      <P>{a.proposition}</P>
      {a.date_warning ? <Notice tone="warn">{a.date_warning}</Notice> : null}
      {open && a.quote ? <Quote>{a.quote}</Quote> : null}
      {open ? CHECKS.map((c) => (
        <Choice key={c.key} label={c.label} options={CHECK_VALUES} value={a.checks[c.key]} disabled={!matter.is_owner || busy}
          onChange={(value) => act('PUT', `/authorities/${a.id}/checks`, { checks: { [c.key]: value } })} />
      )) : null}
      <Row>
        <Btn kind="plain" title={open ? 'Close' : 'Check it'} label={`${open ? 'Close' : 'Check'} ${a.citation}`} onPress={() => setOpen(!open)} />
        {a.source_url ? <Btn kind="link" title="Open the source" onPress={() => openStaticPage(a.source_url!)} /> : null}
        {matter.is_owner ? <Btn kind="danger" title="Remove" busy={busy} label={`Remove ${a.citation}`}
          onPress={() => confirm('Remove this authority?', a.citation, 'Remove', () => act('DELETE', `/authorities/${a.id}`))} /> : null}
      </Row>
    </Card>
  );
}
