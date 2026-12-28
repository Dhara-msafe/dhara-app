import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { openStaticPage } from '@/src/outbound';
import type { MatterCtx } from '../useMatter';
import type { Citation, CitationQuote, RealCase } from '../api';
import { CITATION, CITE_STATE, CITE_SOURCES, QUOTE_RESULT, type CiteSource } from '../labels';
import { longDate } from '../dates';
import { Btn, Bullets, Card, Choice, Field, Notice, P, Pill, Quote, Row, Tick } from '../ui';

export function Citations({ ctx }: { ctx: MatterCtx }) {
  const { matter, act, busy } = ctx;
  const router = useRouter();
  const found = matter.citations;
  const mine = found.items.filter((c) => c.must_verify);
  const others = found.items.filter((c) => !c.must_verify);
  const left = mine.filter((c) => c.state !== 'verified').length;

  return (
    <>
      <Card title="Check every cited case" right={found.at && mine.length ? <Pill tone={left ? 'warn' : 'good'}>{left ? `${left} to verify` : 'All verified'}</Pill> : undefined}>
        <P>DHARA finds the cases cited in your memorandum, research and documents, and looks each one up in a list of reported Supreme Court judgments. No AI is used.</P>
        <P muted>High Court cases, unreported cases, and page numbers in SCC or AIR cannot be checked here. DHARA also cannot tell if a case was later overruled.</P>
        {found.at && found.run_needed ? <Notice tone="warn">The memorandum or research changed after the last check. Check again.</Notice> : null}
        {found.at && found.documents_changed && !found.run_needed ? <Notice>The documents changed after the last check. Check again to look for cases in them.</Notice> : null}
        <Btn title={found.at ? 'Check again' : 'Check the citations'} busy={busy} onPress={() => act('POST', '/citations/run')} testID="studio-check-citations" />
        {found.at ? <P muted>Last checked on {longDate(found.at)}, against {found.list!.count.toLocaleString('en-IN')} judgments up to {longDate(found.list!.last_decided)}.</P> : null}
        {found.at && !found.items.length ? <Notice>No cited cases were found. If there is one, check that it is written with both names or its number.</Notice> : null}
        {found.more ? <Notice tone="warn">There are more citations than DHARA can check at once. Only the first ones are listed.</Notice> : null}
      </Card>
      {mine.map((c) => <CitationCard key={c.id} ctx={ctx} c={c} />)}
      {others.length ? (
        <Card title="Cited only in the documents">
          <P>These may be the other side&apos;s cases. Verify any that matter. They do not hold up the review.</P>
        </Card>
      ) : null}
      {others.map((c) => <CitationCard key={c.id} ctx={ctx} c={c} />)}
      {found.items.length ? (
        <Card title="Next">
          <P>The export has a citation record that shows who verified each case, and when.</P>
          <Btn kind="plain" title="Go to review and export" onPress={() => router.push(`/advocate-studio/matter/${matter.id}/review` as any)} />
          <P muted>Case list: Indian Supreme Court Judgments, Registry of Open Data on AWS, CC BY 4.0.</P>
        </Card>
      ) : null}
    </>
  );
}

function CitationCard({ ctx, c }: { ctx: MatterCtx; c: Citation }) {
  const { matter, act, busy } = ctx;
  const [open, setOpen] = useState<'verify' | 'reject' | 'quotes' | null>(null);
  const path = `/citations/${c.id}`;
  const toggle = (what: 'verify' | 'reject' | 'quotes') => setOpen(open === what ? null : what);
  const attached = matter.documents.filter((d) => d.kind === 'judgment' && d.included && d.status !== 'unreadable');
  const done = c.state === 'verified' || c.state === 'rejected';
  const result = CITATION[c.status];
  const places = usedIn(ctx, c);

  return (
    <Card title={c.title} testID="studio-citation" right={<Pill tone={CITE_STATE[c.state].tone}>{CITE_STATE[c.state].label}</Pill>}>
      <P muted>Used in {places}.</P>
      <Notice tone={result.tone}>{result.text}</Notice>
      {c.status === 'chosen' && !c.looked_up_well && c.was ? <Notice tone="warn">As written, the citation gave this result: {CITATION[c.was].text}</Notice> : null}
      {c.case ? <CaseLine c={c.case} /> : null}
      {c.candidates.length && c.status !== 'chosen' ? (
        <>
          <P bold>{c.status === 'several' ? 'Which one do you mean?' : 'Did you mean one of these?'}</P>
          {c.candidates.map((x) => (
            <React.Fragment key={x.id}>
              <CaseLine c={x} />
              <Row><Btn kind="plain" title="This is the case" label={`This is the case: ${x.name}`} busy={busy} onPress={() => act('PUT', path, { case_id: x.id })} /></Row>
            </React.Fragment>
          ))}
        </>
      ) : null}

      {c.quotes.map((q) => <QuoteResult key={q.text} q={q} />)}
      {c.quotes.length && c.case ? (
        <Btn kind="plain" title="Compare the quotes with the judgment" busy={busy} label={`Compare the quotes with ${c.case.name}`}
          onPress={() => act('POST', `${path}/compare`, {})} testID="studio-compare" />
      ) : null}
      {c.quotes.length ? attached.map((d) => (
        <Btn key={d.id} kind="plain" title={`Compare with “${d.title}”`} busy={busy} onPress={() => act('POST', `${path}/compare`, { doc_id: d.id })} />
      )) : null}
      {c.quotes.length && !c.case && !attached.length ? <P muted>To compare the quoted words, add the judgment in Documents, with the type Judgment.</P> : null}

      {c.check && c.state !== 'recheck' ? (
        <Notice tone={c.state === 'verified' ? 'good' : 'bad'}>
          {`${c.state === 'verified' ? 'Verified' : 'Marked as not to be relied on'} by ${c.check.by_name}${c.check.bar_number ? `, Bar Council number ${c.check.bar_number}` : ''}, on ${longDate(c.check.at)}.${c.check.note ? ` ${c.check.note}` : ''}`}
        </Notice>
      ) : null}
      {c.state === 'verified' && !c.check?.treatment ? <P muted>Nobody has recorded a check for later overruling.</P> : null}
      {c.state === 'recheck' ? <Notice tone="warn">The citation, the case or the quoted words changed after {c.check?.by_name} checked it. Verify it again.</Notice> : null}

      <Row>
        {!done ? <Btn title={open === 'verify' ? 'Close' : 'Verify'} label={`${open === 'verify' ? 'Close' : 'Verify'} ${c.title}`} onPress={() => toggle('verify')} testID="studio-verify" /> : null}
        <Btn kind="plain" title={open === 'quotes' ? 'Close quotes' : c.quotes.length ? 'Edit quotes' : 'Add a quote'} label={`${open === 'quotes' ? 'Close' : 'Edit'} quotes from ${c.title}`} onPress={() => toggle('quotes')} />
        {!done ? <Btn kind="danger" title={open === 'reject' ? 'Close' : 'Do not use'} label={`Do not use ${c.title}`} onPress={() => toggle('reject')} />
          : <Btn kind="danger" title="Undo" label={`Undo the check of ${c.title}`} busy={busy} onPress={() => act('DELETE', `${path}/verify`)} />}
      </Row>
      {open === 'quotes' ? <QuotesForm ctx={ctx} c={c} onDone={() => setOpen(null)} /> : null}
      {open === 'verify' && !done ? <VerifyForm ctx={ctx} c={c} onDone={() => setOpen(null)} /> : null}
      {open === 'reject' && !done ? <RejectForm ctx={ctx} c={c} onDone={() => setOpen(null)} /> : null}
    </Card>
  );
}

function usedIn({ matter }: MatterCtx, c: Citation): string {
  const name = (p: Citation['places'][number]) => {
    if (p.where === 'memorandum') return 'the memorandum';
    if (p.where === 'authority') return 'the research record';
    const d = matter.documents.find((x) => x.id === p.id);
    return d ? `${d.title}, page ${p.page}` : 'a removed document';
  };
  return [...new Set(c.places.map(name))].join('; ');
}

function CaseLine({ c }: { c: RealCase }) {
  return (
    <>
      <Quote where={[c.neutral, c.scr, longDate(c.date)].filter(Boolean).join(' · ')}>{c.name}</Quote>
      <Row><Btn kind="link" title="Open the judgment" label={`Open the judgment ${c.name}`} onPress={() => openStaticPage(c.url)} /></Row>
    </>
  );
}

function QuoteResult({ q }: { q: CitationQuote }) {
  const r = QUOTE_RESULT[q.result ?? 'none'];
  return (
    <>
      <Quote where={q.page ? `Page ${q.page} of ${q.against_name}` : undefined}>{q.text}</Quote>
      <Row><Pill tone={r.tone}>{r.label}</Pill></Row>
      {q.differences.length ? (
        <Bullets items={q.differences.map((d) => (
          !d.judgment ? `You have “${d.quoted}”. The judgment does not.`
            : !d.quoted ? `The judgment also has “${d.judgment}”.`
              : `You have “${d.quoted}”. The judgment has “${d.judgment}”.`))} />
      ) : null}
      {q.result === 'differs' || q.result === 'not_found' ? <P muted>Older reports are scans, so a letter can be misread. Open the judgment and look.</P> : null}
    </>
  );
}

function QuotesForm({ ctx, c, onDone }: { ctx: MatterCtx; c: Citation; onDone: () => void }) {
  const [quotes, setQuotes] = useState<string[]>(c.quotes.length ? c.quotes.map((q) => q.text) : ['']);
  const save = async () => { if (await ctx.act('PUT', `/citations/${c.id}`, { quotes })) onDone(); };
  return (
    <>
      <P muted>This changes only what is compared here. Correct the memorandum itself in the Memorandum step.</P>
      {quotes.map((q, i) => (
        <Field key={i} label={`Quoted words ${i + 1}`} multiline value={q} maxLength={6000} onChangeText={(t) => setQuotes(quotes.map((x, n) => (n === i ? t : x)))} />
      ))}
      <Row>
        {quotes.length < 8 ? <Btn kind="plain" title="One more quote" onPress={() => setQuotes([...quotes, ''])} /> : null}
        <Btn title="Save quotes" busy={ctx.busy} onPress={save} testID="studio-save-quotes" />
      </Row>
    </>
  );
}

function VerifyForm({ ctx, c, onDone }: { ctx: MatterCtx; c: Citation; onDone: () => void }) {
  const [how, setHow] = useState<CiteSource | null>(null);
  const [ticks, setTicks] = useState({ exists: false, quote: false, supports: false, treatment: false });
  const [note, setNote] = useState('');
  const set = (key: keyof typeof ticks) => (value: boolean) => setTicks({ ...ticks, [key]: value });
  const doubtful = !c.looked_up_well || c.quotes.some((q) => q.result !== 'exact');
  const ready = !!how && ticks.exists && ticks.supports && (ticks.quote || !c.quotes.length) && (!doubtful || note.trim().length >= 5);
  const save = async () => { if (await ctx.act('POST', `/citations/${c.id}/verify`, { decision: 'verified', how, ...ticks, note })) onDone(); };
  return (
    <>
      <P>Your name, Bar Council number and the time are saved with this.</P>
      <Choice label="Where did you open the judgment?" options={CITE_SOURCES} value={how} onChange={setHow} />
      <Tick label="I opened it. The names, number and date are right." value={ticks.exists} onChange={set('exists')} />
      {c.quotes.length ? <Tick label="The quoted words are exact." value={ticks.quote} onChange={set('quote')} /> : null}
      <Tick label="It supports the point it is cited for." value={ticks.supports} onChange={set('supports')} />
      <Tick label="I also checked if it was later overruled or doubted (optional)." value={ticks.treatment} onChange={set('treatment')} />
      <Field label={doubtful ? 'What did you find? (needed)' : 'Note (optional)'} multiline value={note} onChangeText={setNote} maxLength={2000}
        hint={doubtful ? 'DHARA could not confirm all of this citation, so say what you saw in the judgment.' : undefined} />
      <Btn title="Save as verified by me" busy={ctx.busy} disabled={!ready} onPress={save} testID="studio-save-verify" />
    </>
  );
}

function RejectForm({ ctx, c, onDone }: { ctx: MatterCtx; c: Citation; onDone: () => void }) {
  const [note, setNote] = useState('');
  const save = async () => { if (await ctx.act('POST', `/citations/${c.id}/verify`, { decision: 'rejected', note })) onDone(); };
  return (
    <>
      <Field label="Why will this case not be relied on?" multiline value={note} onChangeText={setNote} maxLength={2000} />
      <P muted>Then take it out of the memorandum or the research record.</P>
      <Btn title="Mark as not to be relied on" busy={ctx.busy} disabled={note.trim().length < 5} onPress={save} testID="studio-save-reject" />
    </>
  );
}
