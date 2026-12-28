import React, { useState } from 'react';
import type { MatterCtx } from '../useMatter';
import type { DocKind, StudioDoc } from '../api';
import { AttachPanel, Original, ScanProgress, SpeakIn, useScanReader } from '../attach';
import { DOC_STATUS, KINDS, LANGUAGES, kindLabel, type LangCode } from '../labels';
import { confirm } from '../confirm';
import { PassageList, usePassages } from '../passages';
import { Btn, Card, Choice, Field, Notice, P, Pill, Row, Tick } from '../ui';

export function Documents({ ctx }: { ctx: MatterCtx }) {
  const { matter, act, busy } = ctx;
  const own = matter.is_owner;
  const [kind, setKind] = useState<DocKind>('document');
  const [typing, setTyping] = useState(false);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');

  const addTyped = async () => {
    if (await act('POST', '/documents/text', { title, kind, text })) { setTitle(''); setText(''); setTyping(false); }
  };

  return (
    <>
      {own ? (
        <Card title="Add a document">
          <AttachPanel ctx={ctx} section="documents" />
          <Row><Btn kind="link" title={typing ? 'Close' : 'Speak, paste or type text instead'} onPress={() => setTyping(!typing)} /></Row>
          <SpeakIn />
          {typing ? (
            <>
              <Choice label="What is it?" options={KINDS} value={kind} onChange={setKind} />
              <Field label="Name of the document" value={title} onChangeText={setTitle} maxLength={200} />
              <Field label="Text" multiline value={text} onChangeText={setText} />
              <Btn title="Add this text" busy={busy} disabled={!title.trim() || !text.trim()} onPress={addTyped} />
            </>
          ) : null}
        </Card>
      ) : null}
      {matter.documents.length === 0 ? <Notice>No documents yet.</Notice> : null}
      {matter.documents.map((d) => <Doc key={d.id} ctx={ctx} doc={d} />)}
    </>
  );
}

function Doc({ ctx, doc }: { ctx: MatterCtx; doc: StudioDoc }) {
  const { matter, act, busy, token } = ctx;
  const own = matter.is_owner;
  const [open, setOpen] = useState<null | 'read' | 'fix' | 'exclude' | 'kind' | 'scan' | 'replace'>(null);
  const [reason, setReason] = useState('');
  const scan = useScanReader(ctx);
  const recording = /^(audio|video)\//.test(doc.file?.type || '');
  const path = `/documents/${doc.id}`;
  const status = DOC_STATUS[doc.status];
  const toggle = (what: typeof open) => setOpen(open === what ? null : what);

  return (
    <Card title={`${doc.label} ${doc.title}`} right={doc.included ? <Pill tone={status.tone}>{status.label}</Pill> : <Pill>Left out</Pill>} testID="studio-document">
      <P muted>{kindLabel(doc.kind)}, version {doc.version}{doc.source === 'typed' ? ', typed text' : `, ${doc.pages_read} of ${doc.pages_total} pages read`}</P>
      <Original ctx={ctx} doc={doc} />
      {scan.reading ? <ScanProgress doc={doc} /> : doc.included && doc.to_scan.length ? (
        <>
          <Notice tone="warn">{doc.to_scan.length} of {doc.pages_total} pages are still to be read from the scan.</Notice>
          {own ? <Btn title="Read the scan" busy={busy} onPress={() => scan.read(doc.id)} /> : null}
        </>
      ) : doc.included && doc.status === 'unreadable' ? (
        <>
          <Notice tone="warn">{recording ? 'DHARA does not listen to recordings. Say what is in it, in your own words.' : 'No text was found. If it is a photo of a thing or a place, describe what it shows.'}</Notice>
          {own ? <Row><Btn title="Describe what it shows" onPress={() => toggle('fix')} testID="studio-describe" /></Row> : null}
        </>
      ) : doc.included && doc.unread_pages.length ? <Notice tone="warn">These pages have no readable text: {doc.unread_pages.slice(0, 20).join(', ')}. Type the text yourself, or add a clearer copy.</Notice> : null}
      {doc.scanned_pages.length ? <P muted>Read from a scan. Check names, dates and amounts against the original.</P> : null}
      {doc.weak_pages.length ? <Notice tone="warn">Hard to read, so it may have mistakes: page {doc.weak_pages.slice(0, 20).join(', ')}.</Notice> : null}
      {!doc.included ? <P>Reason: {doc.exclude_reason}</P> : null}
      {doc.included && doc.status !== 'unreadable' ? (
        <Tick label="I compared this text with the original." value={doc.acknowledged} disabled={!own || busy}
          onChange={(acknowledged) => act('PATCH', path, { acknowledged })} />
      ) : null}
      <Row>
        <Btn kind="plain" title={open === 'read' ? 'Close the text' : 'Read the text'} onPress={() => toggle('read')} />
        {own ? (
          <>
            <Btn kind="link" title="Correct the text" onPress={() => toggle('fix')} />
            {doc.file && doc.source === 'file' && !recording && (doc.scanned_pages.length || doc.unread_pages.length) ? <Btn kind="link" title="Read the scan again" onPress={() => toggle('scan')} /> : null}
            <Btn kind="link" title="New version" onPress={() => toggle('replace')} />
            <Btn kind="link" title="Change type" onPress={() => toggle('kind')} />
            {doc.included ? <Btn kind="link" title="Leave out" onPress={() => toggle('exclude')} />
              : <Btn kind="link" title="Put back in" busy={busy} onPress={() => act('PATCH', path, { included: true })} />}
            <Btn kind="danger" title="Delete" busy={busy} label={`Delete ${doc.title}`}
              onPress={() => confirm('Delete this document?', 'Its text and notes are erased and cannot be brought back.', 'Delete', () => act('DELETE', path))} />
          </>
        ) : null}
      </Row>
      {open === 'read' ? <PassageList token={token} matterId={matter.id} doc={doc} /> : null}
      {open === 'fix' ? <FixText ctx={ctx} doc={doc} onDone={() => setOpen('read')} /> : null}
      {open === 'scan' ? (
        <Choice<LangCode> label="Read it again in which language?" options={LANGUAGES} value={null} disabled={busy}
          onChange={(lang) => { setOpen(null); scan.read(doc.id, { lang, again: true }); }} />
      ) : null}
      {open === 'replace' ? (
        <>
          <Notice tone="warn">The new file takes the place of this one, and this original is erased. Facts from it must be checked again.</Notice>
          <AttachPanel ctx={ctx} section="documents" replaces={doc} onDone={() => setOpen(null)} />
        </>
      ) : null}
      {open === 'kind' ? <Choice options={KINDS} value={doc.kind} disabled={busy} onChange={async (kind) => { if (await act('PATCH', path, { kind })) setOpen(null); }} /> : null}
      {open === 'exclude' ? (
        <>
          <Field label="Why is it left out?" value={reason} onChangeText={setReason} maxLength={500} />
          <Btn title="Leave it out" busy={busy} disabled={!reason.trim()}
            onPress={async () => { if (await act('PATCH', path, { included: false, exclude_reason: reason })) setOpen(null); }} />
        </>
      ) : null}
    </Card>
  );
}

function FixText({ ctx, doc, onDone }: { ctx: MatterCtx; doc: StudioDoc; onDone: () => void }) {
  const { items } = usePassages(ctx.token, ctx.matter.id, doc);
  const [text, setText] = useState<string | null>(null);
  const value = text ?? (items || []).map((p) => p.text).join('\n\n');
  return (
    <>
      {items?.length ? <Notice tone="warn">Saving makes a new version, kept as typed text. Page numbers are lost, and facts taken from this document must be checked again.</Notice> : null}
      <Field label={doc.kind === 'evidence' ? 'What it shows or says' : 'Text of the document'} multiline value={value} onChangeText={setText} />
      <Btn title={items?.length ? 'Save as a new version' : 'Save'} busy={ctx.busy} disabled={text === null || !text.trim()}
        onPress={async () => { if (await ctx.act('PUT', `/documents/${doc.id}/text`, { text })) onDone(); }} />
    </>
  );
}
