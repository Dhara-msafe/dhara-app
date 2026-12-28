/** Ask a legal question. The answer rests only on Supreme Court judgments, and
 *  every quotation shown was cut from the judgment by the server, not typed by the AI. */
import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { openStaticPage } from '@/src/outbound';
import type { MatterCtx } from '../useMatter';
import { studio, type AnswerPoint, type AskedQuestion, type AskedQuestions, type RealCase } from '../api';
import { ASK_STEPS } from '../labels';
import { confirm } from '../confirm';
import { longDate } from '../dates';
import { Btn, Bullets, Card, Choice, Field, Loading, Notice, P, Pill, Quote, Row } from '../ui';

const STANCE = [{ value: 'for', label: 'Helps the client' }, { value: 'against', label: 'Against the client' }] as const;
const running = (a: AskedQuestion) => a.stage !== 'done' && a.stage !== 'failed';
const caseLine = (c: RealCase) => [c.neutral, c.scr, longDate(c.date)].filter(Boolean).join(' · ');

export function Ask({ ctx }: { ctx: MatterCtx }) {
  const { matter, run, reload, busy, token } = ctx;
  const path = `/matters/${matter.id}/questions`;
  const [data, setData] = useState<AskedQuestions | null>(null);
  const [question, setQuestion] = useState('');
  const [failed, setFailed] = useState(false);
  const own = matter.is_owner;

  const load = useCallback(async () => {
    if (!token) return;
    try { setData(await studio<AskedQuestions>(token, 'GET', path)); setFailed(false); } catch { setFailed(true); }
  }, [token, path]);
  useEffect(() => { load(); }, [load]);

  const working = !!data?.items.some(running);
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(load, 2500);
    return () => { clearInterval(timer); reload(); };  // the list of what is still unknown can change
  }, [working, load, reload]);

  const ask = async (use_ai: boolean) => {
    const a = await run((t) => studio<AskedQuestion>(t, 'POST', path, { question, use_ai }));
    if (a) { setQuestion(''); setData((d) => d && { ...d, items: [a, ...d.items] }); }
  };
  const remove = (a: AskedQuestion) => confirm('Delete this answer?', a.question, 'Delete', async () => {
    if (await run((t) => studio<{ ok: boolean }>(t, 'DELETE', `${path}/${a.id}`))) await load();
  });

  if (!data) return failed ? <Card><Notice tone="bad">This could not be loaded.</Notice><Btn title="Try again" onPress={load} /></Card> : <Loading />;
  const short = question.trim().length < 10;
  return (
    <>
      <Card title="Ask the Supreme Court judgments">
        <P>{data.ai ? 'DHARA finds the judgments, writes an answer only from them, and checks every quote and case before you see it.'
          : 'DHARA finds the judgments that deal with your question and shows the paragraphs that fit best. No AI is used.'}</P>
        {!data.ready ? <Notice tone="warn">The judgments are not loaded for searching yet.</Notice> : null}
        {own && data.ready ? (
          <>
            <Field label="Your legal question" multiline value={question} onChangeText={setQuestion} maxLength={1000}
              placeholder="Example: Can the police arrest at once in a case under section 498-A?" />
            {data.ai ? <P muted>Only this question is sent to the AI ({data.place}). Your documents are not. The names of your client and the other side are taken out. Leave out other private details.</P> : null}
            <Row>
              {data.ai ? <Btn title="Get an answer" busy={busy || working} disabled={short} onPress={() => ask(true)} testID="studio-ask" /> : null}
              <Btn title={data.ai ? 'Only find judgments' : 'Find judgments'} kind={data.ai ? 'plain' : 'main'} busy={busy || working} disabled={short} onPress={() => ask(false)} testID="studio-find" />
            </Row>
          </>
        ) : null}
        <P muted>Reported Supreme Court judgments only. High Court and unreported cases are not here, and DHARA cannot tell if a case was later overruled.</P>
      </Card>
      {failed ? <Notice tone="warn">The connection was lost. The answer is still being made. Trying again.</Notice> : null}
      {data.items.map((a, i) => <Answer key={a.id} ctx={ctx} a={a} first={i === 0} onDelete={own ? () => remove(a) : undefined} />)}
      {data.items.length ? <P muted>Judgments: Indian Supreme Court Judgments, Registry of Open Data on AWS, CC BY 4.0.</P> : null}
    </>
  );
}

function Answer({ ctx, a, first, onDelete }: { ctx: MatterCtx; a: AskedQuestion; first: boolean; onDelete?: () => void }) {
  const [open, setOpen] = useState(first);
  const [cases, setCases] = useState(false);
  const r = a.result;
  if (running(a)) return <Card title={a.question} testID="studio-answer"><Progress a={a} /></Card>;
  if (!r) return <Card title={a.question} testID="studio-answer"><Notice tone="bad">{a.error}</Notice>{onDelete ? <Row><Btn kind="danger" title="Delete" busy={ctx.busy} onPress={onDelete} label={`Delete the answer to ${a.question}`} /></Row> : null}</Card>;
  const points = r.for.length + r.against.length;
  return (
    <Card title={a.question} testID="studio-answer">
      <P muted>{longDate(a.at)}{r.model ? `. Written by AI (${r.model}) from ${r.cases.length} judgments. It can be wrong or incomplete, so open the judgments before you rely on it.` : ''}</P>
      {open ? (
        <>
          {a.asked !== a.question ? <P muted>Sent as: “{a.asked}”</P> : null}
          {!r.cases.length ? <Notice tone="warn">No judgment was found for these words. That does not mean there is none. Try the words a judgment would use.</Notice> : null}
          {a.use_ai && r.cases.length && !r.for.length ? <Notice tone="warn">{points ? 'The judgments found do not answer the question directly.' : 'No point could be proved from the judgments found, so no answer is given.'} Read the judgments below, or ask in other words.</Notice> : null}
          {r.for.map((p, i) => <Point key={i} ctx={ctx} p={p} n={i + 1} />)}
          {r.against.length ? <P bold>Limits, exceptions and points the other way</P> : null}
          {r.against.map((p, i) => <Point key={i} ctx={ctx} p={p} n={r.for.length + i + 1} />)}
          {r.gaps.length ? <><P bold>Not settled by these judgments</P><Bullets items={[...new Set(r.gaps)]} /></> : null}
          {r.dropped ? <Notice>{r.dropped === 1 ? '1 point the AI wrote was' : `${r.dropped} points the AI wrote were`} removed, because the judgments did not prove {r.dropped === 1 ? 'it' : 'them'}.</Notice> : null}
          {r.unopened ? <Notice tone="warn">{r.unopened === 1 ? '1 judgment' : `${r.unopened} judgments`} could not be opened in time. {a.use_ai ? 'The answer does not use it. ' : ''}Ask again in a minute to include it.</Notice> : null}
          {a.use_ai && r.cases.length ? <Row><Btn kind="plain" title={cases ? 'Close the judgments' : `See the ${r.cases.length} judgments found`} onPress={() => setCases(!cases)} testID="studio-answer-cases" /></Row> : null}
          {(cases || !a.use_ai) && r.cases.length ? <P muted>These paragraphs match your words best. A paragraph can also be the argument of a party, so read the judgment before you quote it.</P> : null}
          {cases || !a.use_ai ? r.cases.map((c) => <Found key={c.id} ctx={ctx} c={c} />) : null}
        </>
      ) : null}
      <Row>
        <Btn kind="plain" title={open ? 'Close' : 'Open'} label={`${open ? 'Close' : 'Open'} the answer to ${a.question}`} onPress={() => setOpen(!open)} />
        {onDelete ? <Btn kind="danger" title="Delete" busy={ctx.busy} onPress={onDelete} label={`Delete the answer to ${a.question}`} /> : null}
      </Row>
    </Card>
  );
}

function Progress({ a }: { a: AskedQuestion }) {
  const steps = ASK_STEPS.filter((x) => a.use_ai || !x.ai);
  const at = steps.findIndex((x) => x.stage === a.stage);
  return (
    <>
      {steps.map((x, i) => (
        <Row key={x.stage}><Pill tone={i < at ? 'good' : i === at ? 'info' : 'plain'}>{i < at ? 'Done' : i === at ? 'Now' : 'Next'}</Pill><P muted={i > at}>{x.label}</P></Row>
      ))}
      <P muted>This can take a minute or two. You can leave this page and come back.</P>
    </>
  );
}

function Point({ ctx, p, n }: { ctx: MatterCtx; p: AnswerPoint; n: number }) {
  return (
    <>
      <P bold>{n}. {p.text}</P>
      {p.support === 'partly' ? <Notice tone="warn">The quoted words support only part of this. Read the judgment closely.</Notice> : null}
      {p.support === 'unchecked' ? <Notice tone="warn">The quote is real, but the second check, that it supports this point, did not run.</Notice> : null}
      {p.sources.map((x) => <Source key={`${x.case.id}-${x.quote}`} ctx={ctx} c={x.case} quote={x.quote} page={x.page} point={p.text} />)}
    </>
  );
}

function Source({ ctx, c, quote, page, point }: { ctx: MatterCtx; c: RealCase; quote: string; page: number; point: string }) {
  const [using, setUsing] = useState(false);
  return (
    <>
      <Quote where={`${c.name} · ${caseLine(c)} · page ${page} of the report`}>“{quote}”</Quote>
      <Row>
        <Btn kind="link" title="Open the judgment" label={`Open the judgment ${c.name}`} onPress={() => openStaticPage(c.url)} />
        {ctx.matter.is_owner ? <Btn kind="plain" title={using ? 'Close' : 'Use in research'} label={`${using ? 'Close' : 'Use in research'}: ${c.name}`} onPress={() => setUsing(!using)} testID="studio-use-source" /> : null}
      </Row>
      {using ? <UseForm ctx={ctx} c={c} quote={quote} point={point} /> : null}
    </>
  );
}

function UseForm({ ctx, c, quote, point }: { ctx: MatterCtx; c: RealCase; quote: string; point: string }) {
  const router = useRouter();
  const [text, setText] = useState(point);
  const [stance, setStance] = useState<'for' | 'against' | null>(null);
  const [saved, setSaved] = useState(false);
  const save = async () => {
    const body = { kind: 'judgment', citation: [c.name, c.neutral || c.scr].filter(Boolean).join(', ').slice(0, 400), proposition: text, stance, quote, source_url: c.url };
    if (await ctx.act('POST', '/authorities', body)) setSaved(true);
  };
  if (saved) {
    return (
      <>
        <Notice tone="good">Added to the research record. Run the citation check, then open the judgment and verify it.</Notice>
        <Row><Btn kind="plain" title="Go to the citation check" onPress={() => router.push(`/advocate-studio/matter/${ctx.matter.id}/citations` as any)} /></Row>
      </>
    );
  }
  return (
    <>
      <Field label="The point, in your own words" multiline value={text} onChangeText={setText} maxLength={2000} />
      <Choice label="For this client, does it help?" options={STANCE} value={stance} onChange={setStance} />
      <Btn title="Add to the research record" busy={ctx.busy} disabled={!stance || text.trim().length < 3} onPress={save} testID="studio-add-source" />
    </>
  );
}

function Found({ ctx, c }: { ctx: MatterCtx; c: NonNullable<AskedQuestion['result']>['cases'][number] }) {
  return (
    <>
      <P bold>{c.name}</P>
      <P muted>{caseLine(c)}</P>
      {c.passages.length ? c.passages.map((p) => <Source key={p.text} ctx={ctx} c={c} quote={p.text} page={p.page} point="" />)
        : <Row><Btn kind="link" title="Open the judgment" label={`Open the judgment ${c.name}`} onPress={() => openStaticPage(c.url)} /></Row>}
    </>
  );
}
