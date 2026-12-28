import React, { useEffect, useState } from 'react';
import type { MatterCtx } from '../useMatter';
import { studio } from '../api';
import { Card, Loading, Notice, P } from '../ui';

interface Entry { action: string; at: string; rev: number; by_name: string }

const WORDS: Record<string, string> = {
  'matter.create': 'Matter started', 'reviewer.add': 'Reviewer added', 'reviewer.remove': 'Reviewer removed',
  'instructions.save': 'Instructions saved', 'document.add': 'Document added', 'document.replace': 'New version of a document',
  'document.scan': 'Scan read', 'document.edit': 'Document details changed', 'document.delete': 'Document deleted', 'fact.add': 'Fact added', 'fact.edit': 'Fact changed',
  'fact.check': 'Fact checked', 'fact.delete': 'Fact deleted', 'position.record': 'Position recorded', 'research.save': 'Research record saved',
  'research.search': 'Law library searched', 'authority.add': 'Authority added', 'authority.check': 'Authority checked', 'authority.delete': 'Authority removed',
  'draft.build': 'Memorandum built', 'draft.save': 'Memorandum edited', 'review.record': 'Review recorded', export: 'Matter file downloaded',
  'judgments.ask': 'Question asked to the judgments', 'judgments.search': 'Judgments searched', 'judgments.delete': 'Answer deleted',
  'citation.run': 'Citations looked up', 'citation.edit': 'Citation changed', 'citation.compare': 'Quote compared with the judgment',
  'citation.verified': 'Citation verified', 'citation.rejected': 'Citation marked as not to be used', 'citation.withdraw': 'Citation check undone',
  'order.add': 'Direction added', 'order.delete': 'Direction deleted', 'task.confirm': 'Task confirmed', 'task.done': 'Task done', 'task.reopen': 'Task opened again',
  'hearing.add': 'Hearing added', 'hearing.delete': 'Hearing removed', 'contract.run': 'Contract review run', 'contract.review': 'Contract review finished',
  'contract.accept': 'Contract wording accepted', 'contract.reject': 'Contract point rejected', 'contract.revise': 'Contract point reworded', 'contract.reopen': 'Contract point opened again',
  'annotation.save': 'Judgment note saved', 'annotation.delete': 'Judgment note deleted', 'handover.save': 'Handover saved', 'handover.consent': 'Consent recorded',
  'handover.revoke': 'Handover stopped', 'handover.download': 'Handover file downloaded',
};

export function History({ ctx }: { ctx: MatterCtx }) {
  const { token, matter } = ctx;
  const [rows, setRows] = useState<Entry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (token) studio<Entry[]>(token, 'GET', `/matters/${matter.id}/history`).then(setRows).catch((e) => setError(e.message));
  }, [token, matter.id]);
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!rows) return <Loading />;
  return (
    <Card title="Who did what">
      {rows.map((r) => <P key={`${r.rev}-${r.at}-${r.action}`}>{new Date(r.at).toLocaleString('en-IN')}: {WORDS[r.action] ?? r.action}, by {r.by_name}</P>)}
    </Card>
  );
}
