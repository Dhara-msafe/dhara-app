import React, { useState } from 'react';
import * as DocumentPicker from 'expo-document-picker';
import type { MatterCtx } from '../useMatter';
import { uploadDocument, type DocKind, type StudioDoc } from '../api';
import { DOC_STATUS, KINDS, kindLabel } from '../labels';
import { confirm } from '../confirm';
import { PassageList, usePassages } from '../passages';
import { Btn, Card, Choice, Field, Notice, P, Pill, Row, Tick } from '../ui';

const TYPES = ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain', 'image/jpeg', 'image/png'];

export function Documents({ ctx }: { ctx: MatterCtx }) {
  const { matter, act, run, show, busy } = ctx;
  const own = matter.is_owner;
  const [kind, setKind] = useState<DocKind>('document');
  const [typing, setTyping] = useState(false);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');

  const upload = async (as: DocKind, replaces?: string) => {
    const picked = await DocumentPicker.getDocumentAsync({ type: TYPES, copyToCacheDirectory: true });
    const file = picked.canceled ? null : picked.assets[0];
    if (!file) return;
    await run(async (token, rev) => show(await uploadDocument(token, matter.id, rev,
      { uri: file.uri, name: file.name, type: file.mimeType || 'application/octet-stream' }, as, replaces)));
  };
  const addTyped = async () => {
    if (await act('POST', '/documents/text', { title, kind, text })) { setTitle(''); setText(''); setTyping(false); }
  };

  return (
    <>
      {own ? (
        <Card title="Add a document">
          <Choice label="What is it?" options={KINDS} value={kind} onChange={setKind} />
          <Row>
            <Btn title="Choose a file" busy={busy} onPress={() => upload(kind)} testID="studio-upload" />
            <Btn kind="plain" title={typing ? 'Close' : 'Paste or type text'} onPress={() => setTyping(!typing)} />
          </Row>
          {typing ? (
            <>
              <Field label="Name of the document" value={title} onChangeText={setTitle} maxLength={200} />
              <Field label="Text" multiline value={text} onChangeText={setText} />
              <Btn title="Add this text" busy={busy} disabled={!title.trim() || !text.trim()} onPress={addTyped} />
            </>
          ) : null}
          <P muted>PDF, Word, text or photo, up to 15 MB. DHARA keeps the text and a digital fingerprint of the file. Keep the original safe yourself.</P>
        </Card>
      ) : null}
      {matter.documents.length === 0 ? <Notice>No documents yet.</Notice> : null}
      {matter.documents.map((d) => <Doc key={d.id} ctx={ctx} doc={d} onReplace={() => upload(d.kind, d.id)} />)}
    </>
  );
}

function Doc({ ctx, doc, onReplace }: { ctx: MatterCtx; doc: StudioDoc; onReplace: () => void }) {
  const { matter, act, busy, token } = ctx;
  const own = matter.is_owner;
  const [open, setOpen] = useState<null | 'read' | 'fix' | 'exclude' | 'kind'>(null);
  const [reason, setReason] = useState('');
  const path = `/documents/${doc.id}`;
  const status = DOC_STATUS[doc.status];
  const toggle = (what: typeof open) => setOpen(open === what ? null : what);

  return (
    <Card title={`${doc.label} ${doc.title}`} right={doc.included ? <Pill tone={status.tone}>{status.label}</Pill> : <Pill>Left out</Pill>} testID="studio-document">
      <P muted>{kindLabel(doc.kind)}, version {doc.version}{doc.source === 'typed' ? ', typed text' : `, ${doc.pages_read} of ${doc.pages_total} pages read`}</P>
      {doc.included && doc.unread_pages.length ? <Notice tone="warn">These pages have no readable text: {doc.unread_pages.slice(0, 20).join(', ')}. Type the text yourself, or add a clearer copy.</Notice> : null}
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
            <Btn kind="link" title="New version" busy={busy} onPress={onReplace} />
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
      <Notice tone="warn">Saving makes a new version, kept as typed text. Page numbers are lost, and facts taken from this document must be checked again.</Notice>
      <Field label="Text of the document" multiline value={value} onChangeText={setText} />
      <Btn title="Save as a new version" busy={ctx.busy} disabled={text === null || !text.trim()}
        onPress={async () => { if (await ctx.act('PUT', `/documents/${doc.id}/text`, { text })) onDone(); }} />
    </>
  );
}
