import React, { useState } from 'react';
import type { MatterCtx } from '../useMatter';
import { downloadZip } from '../api';
import { Btn, Bullets, Card, Field, Notice, P, Pill, Row, Tick } from '../ui';

export function Review({ ctx }: { ctx: MatterCtx }) {
  const { matter, act, run, busy } = ctx;
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [seen, setSeen] = useState(false);
  const left = matter.stages.flatMap((s) => s.blockers);
  const review = matter.review;

  return (
    <>
      <Card title={left.length ? 'Before a review' : 'Ready for review'} right={left.length ? <Pill tone="warn">{left.length} to do</Pill> : <Pill tone="good">Ready</Pill>}>
        {left.length ? <Bullets items={left} /> : <P>Every step before the review is done.</P>}
      </Card>
      <Card title="Still unknown">
        <P muted>These do not stop a review. They are printed in every export.</P>
        <Bullets items={matter.gaps} />
      </Card>

      {review ? (
        <Card title="Review" right={review.current ? <Pill tone="good">Current</Pill> : <Pill tone="bad">Out of date</Pill>}>
          <P>Reviewed by {review.by_name}.</P>
          {review.note ? <P>{review.note}</P> : null}
          {!review.current && review.changed.length ? <Notice tone="warn">Changed since the review: {review.changed.join(', ')}. It needs a new review.</Notice> : null}
        </Card>
      ) : null}

      {matter.is_owner ? (
        <Card title="Reviewers">
          <P>A different advocate reviews the file, signed in as themselves. They can read everything here and cannot change it.</P>
          {matter.reviewers.map((r) => (
            <Row key={r.user_id}><P bold>{r.name}</P><Btn kind="danger" title="Remove" label={`Remove ${r.name}`} busy={busy} onPress={() => act('DELETE', `/reviewers/${r.user_id}`)} /></Row>
          ))}
          <Field label="Email the advocate uses in DHARA" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" inputMode="email" />
          <Btn kind="plain" title="Add this reviewer" busy={busy} disabled={!email.includes('@')}
            onPress={async () => { if (await act('POST', '/reviewers', { email })) setEmail(''); }} testID="studio-add-reviewer" />
        </Card>
      ) : (
        <Card title="Record your review">
          <Field label="Note for the file" multiline value={note} onChangeText={setNote} maxLength={2000} />
          <Tick label="I have read what is still unknown." value={seen} onChange={setSeen} />
          <Btn title="Record my review" busy={busy} disabled={!seen || left.length > 0} testID="studio-record-review"
            onPress={async () => { if (await act('POST', '/review', { note, gaps_seen: seen })) { setNote(''); setSeen(false); } }} />
        </Card>
      )}

      <Card title="Export">
        <P>One zip with the memorandum in Word and PDF, the facts, dates, sources, research and citation record, and the original and text of each document.</P>
        {!review?.current ? <Notice tone="warn">Without a current review, every page says WORKING COPY.</Notice> : null}
        <Btn title="Download the matter file" busy={busy} disabled={!matter.draft || matter.draft.stale} testID="studio-export"
          onPress={() => run((token) => downloadZip(token, `/matters/${matter.id}/export`, `DHARA_matter_${matter.id.slice(0, 8)}_rev${matter.rev}.zip`))} />
        {!matter.draft || matter.draft.stale ? <P muted>{matter.draft ? 'Build the memorandum again first.' : 'Build the memorandum first.'}</P> : null}
      </Card>
    </>
  );
}
