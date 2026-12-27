import React, { useState } from 'react';
import type { MatterCtx } from '../useMatter';
import { Btn, Card, Field, Notice, P, Quote, Row } from '../ui';

export function Draft({ ctx }: { ctx: MatterCtx }) {
  const { matter, act, busy } = ctx;
  const own = matter.is_owner;
  const d = matter.draft;
  // null: nothing typed since the last save, so the server's text is shown.
  const [typed, setTyped] = useState<string | null>(null);
  const [older, setOlder] = useState(false);
  const build = async () => { if (await act('POST', '/draft/build')) setTyped(null); };
  const save = async () => { if (await act('PUT', '/draft', { text: typed })) setTyped(null); };

  return (
    <>
      <Card title="Build from the file">
        <P>DHARA puts your instructions, checked facts, dates and research into one memorandum. It adds no facts or law of its own, and no AI is used.</P>
        {d?.stale ? <Notice tone="warn">These parts changed after the memorandum was built: {d.changed.join(', ')}. Build it again.</Notice> : null}
        {typed !== null ? <Notice tone="warn">Save your changes before you build again.</Notice> : null}
        {own ? <Btn title={d ? 'Build it again' : 'Build the memorandum'} busy={busy} disabled={typed !== null} onPress={build} testID="studio-build" /> : null}
        {d?.edited_at && own ? <P muted>Your edited text is kept as the earlier version when you build again.</P> : null}
      </Card>
      {d ? (
        <Card title="Memorandum">
          {d.blanks.length ? <Notice tone="warn">Still to fill in: {d.blanks.join(', ')}</Notice> : null}
          {d.unmatched.length ? <Notice tone="bad">Not found in any document or instruction: {d.unmatched.join(', ')}. Check each one.</Notice> : null}
          <Field label="Text" multiline value={typed ?? d.text} editable={own && !busy} onChangeText={setTyped} testID="studio-draft-text" tall />
          {own ? <Btn title="Save changes" busy={busy} disabled={typed === null} onPress={save} /> : null}
        </Card>
      ) : null}
      {d?.previous ? (
        <Card title="Earlier version">
          <Row><Btn kind="plain" title={older ? 'Close' : 'Read the earlier version'} onPress={() => setOlder(!older)} /></Row>
          {older ? <Quote>{d.previous}</Quote> : null}
        </Card>
      ) : null}
    </>
  );
}
