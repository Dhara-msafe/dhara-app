import React, { useState } from 'react';
import type { MatterCtx } from '../useMatter';
import { studio, type Order } from '../api';
import { longDate } from '../dates';
import { confirm } from '../confirm';
import { SourcePicker } from '../passages';
import { Btn, Card, DateField, Field, Notice, P, Pill, Quote, Row } from '../ui';

interface Suggestion { doc_id: string; doc_title: string; passage: number; page: number; text: string; interval: string | null; party: string | null }

export function Orders({ ctx }: { ctx: MatterCtx }) {
  const { matter, act, run, busy } = ctx;
  const own = matter.is_owner;
  const [found, setFound] = useState<Suggestion[] | null>(null);
  const [manual, setManual] = useState(false);
  const orders = matter.documents.filter((d) => d.kind === 'order' && d.included && d.status !== 'unreadable');
  const look = async () => {
    const r = await run((token) => studio<Suggestion[]>(token, 'GET', `/matters/${matter.id}/suggestions/orders`));
    if (r) setFound(r);
  };
  const add = async (s: Suggestion) => {
    const { doc_id, passage, text, interval, party } = s;
    if (await act('POST', '/orders', { doc_id, passage, text, interval, party })) setFound((all) => (all || []).filter((x) => x !== s));
  };

  return (
    <>
      <Notice>DHARA does not work out legal deadlines. You choose each task date after reading the order and the rules that apply.</Notice>
      {own ? (
        <Card title="Find directions in an order">
          {!orders.length ? <P>Add a court order in Documents first, with the type “Court order”.</P> : (
            <Row>
              <Btn title="Look for directions" busy={busy} onPress={look} testID="studio-find-orders" />
              <Btn kind="plain" title={manual ? 'Close' : 'Choose a paragraph myself'} onPress={() => setManual(!manual)} />
            </Row>
          )}
          {manual ? <Manual ctx={ctx} onDone={() => setManual(false)} /> : null}
          {found && !found.length ? <P muted>No other direction was found. Read the whole order yourself too.</P> : null}
          {(found || []).map((s) => (
            <React.Fragment key={`${s.doc_id}-${s.passage}-${s.text}`}>
              <Quote where={`${s.doc_title}, page ${s.page}`}>{s.text}</Quote>
              <Row>{s.interval ? <Pill>Says: {s.interval}</Pill> : null}<Btn kind="plain" title="Add this direction" label={`Add this direction: ${s.text}`} busy={busy} onPress={() => add(s)} /></Row>
            </React.Fragment>
          ))}
        </Card>
      ) : null}
      {matter.orders.map((o) => <Direction key={o.id} ctx={ctx} order={o} />)}
      <Hearings ctx={ctx} />
    </>
  );
}

function Manual({ ctx, onDone }: { ctx: MatterCtx; onDone: () => void }) {
  const { matter, act, busy, token } = ctx;
  const [src, setSrc] = useState<{ doc: string | null; n: number | null }>({ doc: null, n: null });
  const [text, setText] = useState('');
  return (
    <>
      <SourcePicker token={token} matterId={matter.id} docs={matter.documents.filter((d) => d.kind === 'order' && d.included && d.status !== 'unreadable')}
        docId={src.doc} passage={src.n} onChange={(doc, p) => { setSrc({ doc, n: p?.n ?? null }); setText(p?.text.slice(0, 2000) ?? ''); }} />
      {src.n ? <Field label="Words of the direction" hint="Shorten it if you like, but keep the exact words." multiline value={text} onChangeText={setText} maxLength={2000} /> : null}
      <Btn title="Add this direction" busy={busy} disabled={!src.n || text.trim().length < 5}
        onPress={async () => { if (await act('POST', '/orders', { doc_id: src.doc, passage: src.n, text })) onDone(); }} />
    </>
  );
}

function Direction({ ctx, order }: { ctx: MatterCtx; order: Order }) {
  const { matter, act, busy } = ctx;
  const own = matter.is_owner;
  const t = order.task;
  const doc = matter.documents.find((d) => d.id === order.doc_id);
  const [open, setOpen] = useState(false);
  const [party, setParty] = useState(order.party || order.suggested_party || '');
  const [title, setTitle] = useState(t?.title || '');
  const [owner, setOwner] = useState(t?.owner || '');
  const [received, setReceived] = useState<string | null | undefined>(order.received_date);
  const [day, setDay] = useState<string | null | undefined>(t?.date ?? null);
  const pill = !t ? <Pill tone="warn">No task yet</Pill> : t.state === 'done' ? <Pill tone="good">Done</Pill>
    : t.state === 'reconfirm' ? <Pill tone="bad">Confirm again</Pill> : <Pill tone="info">{longDate(t.date)}</Pill>;
  return (
    <Card title={t?.title || 'Direction'} right={pill} testID="studio-direction">
      <Quote where={`${doc ? `${doc.label} ${doc.title}` : 'Document'}, page ${order.page}`}>{order.text}</Quote>
      {order.interval ? <P>Time given in the order: {order.interval}</P> : null}
      {t ? <P>{order.party} must act. {t.owner} does the work by {longDate(t.date)}. Order received on {longDate(order.received_date)}.</P> : null}
      {t?.state === 'reconfirm' ? <Notice tone="bad">The order or its details changed after this task was confirmed. Check the task again.</Notice> : null}
      {own ? (
        <Row>
          {t && t.state !== 'reconfirm' ? <Btn kind="plain" busy={busy} title={t.state === 'done' ? 'Not done' : 'Mark as done'} label={`${t.state === 'done' ? 'Not done' : 'Mark as done'}: ${t.title}`} onPress={() => act('POST', `/orders/${order.id}/done?done=${t.state !== 'done'}`)} /> : null}
          <Btn kind={t ? 'link' : 'main'} title={open ? 'Close' : t ? 'Change the task' : 'Make a task'} onPress={() => setOpen(!open)} />
          <Btn kind="danger" title="Delete" busy={busy} label="Delete this direction"
            onPress={() => confirm('Delete this direction and its task?', order.text, 'Delete', () => act('DELETE', `/orders/${order.id}`))} />
        </Row>
      ) : null}
      {open ? (
        <>
          <Field label="Who must act under the order?" value={party} onChangeText={setParty} maxLength={200} />
          <DateField label="Date the order was received" value={received} onChange={setReceived} />
          <Field label="Task" value={title} onChangeText={setTitle} placeholder="Example: File the reply affidavit" maxLength={300} />
          <Field label="Who does it?" value={owner} onChangeText={setOwner} maxLength={120} />
          <DateField label="Your date for the work" value={day} onChange={setDay} hint="This is your office date, not a legal deadline." />
          <Btn title="Confirm the task" busy={busy} disabled={!received || !day || title.trim().length < 3 || owner.trim().length < 2 || party.trim().length < 2} testID="studio-confirm-task"
            onPress={async () => { if (await act('POST', `/orders/${order.id}/task`, { party, received_date: received, title, owner, task_date: day })) setOpen(false); }} />
        </>
      ) : null}
    </Card>
  );
}

function Hearings({ ctx }: { ctx: MatterCtx }) {
  const { matter, act, busy } = ctx;
  const [n, setN] = useState(0); // a new number empties the date box after a save
  const [day, setDay] = useState<string | null | undefined>(null);
  const [court, setCourt] = useState('');
  const [purpose, setPurpose] = useState('');
  const add = async () => {
    if (await act('POST', '/hearings', { date: day, court, purpose })) { setDay(null); setCourt(''); setPurpose(''); setN(n + 1); }
  };
  return (
    <Card title="Hearings">
      {!matter.hearings.length ? <P muted>No hearings yet.</P> : null}
      {matter.hearings.map((h) => (
        <Row key={h.id}>
          <P><P bold>{longDate(h.date)}</P>, {h.court}{h.purpose ? `. ${h.purpose}` : ''}</P>
          {matter.is_owner ? <Btn kind="danger" title="Remove" label={`Remove the hearing on ${longDate(h.date)}`} busy={busy} onPress={() => act('DELETE', `/hearings/${h.id}`)} /> : null}
        </Row>
      ))}
      {matter.is_owner ? (
        <>
          <DateField key={n} label="Hearing date" value={day} onChange={setDay} />
          <Field label="Court" value={court} onChangeText={setCourt} maxLength={200} />
          <Field label="Purpose" value={purpose} onChangeText={setPurpose} maxLength={300} />
          <Btn kind="plain" title="Add the hearing" busy={busy} disabled={!day || court.trim().length < 2} onPress={add} testID="studio-add-hearing" />
          <P muted>Dates are typed by you. DHARA is not connected to any court, so check the cause list.</P>
        </>
      ) : null}
    </Card>
  );
}
