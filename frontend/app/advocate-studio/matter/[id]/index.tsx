/** The matter desk: the six steps, what to do next, and what is still unknown. */
import React from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { studio, type StageKey } from '@/src/studio/api';
import { confirm } from '@/src/studio/confirm';
import { SECTION_TITLES, type SectionKey } from '@/src/studio/labels';
import { useMatter } from '@/src/studio/useMatter';
import { Btn, Bullets, Card, LinkRow, Loading, P, Pill, Screen } from '@/src/studio/ui';

const TOOLS: { key: SectionKey; icon: React.ComponentProps<typeof LinkRow>['icon']; sub: string }[] = [
  { key: 'ask', icon: 'search-outline', sub: 'Ask a legal question, and read what the Supreme Court said' },
  { key: 'citations', icon: 'shield-checkmark-outline', sub: 'Look up every cited case, and record who verified it' },
  { key: 'orders', icon: 'checkbox-outline', sub: 'Turn a court order into dated tasks, and add hearings' },
  { key: 'contracts', icon: 'reader-outline', sub: 'Go through a contract with a set of questions' },
  { key: 'judgments', icon: 'bookmark-outline', sub: 'Mark facts, arguments, reasoning and holding' },
  { key: 'handover', icon: 'share-outline', sub: 'Give chosen records to someone, with consent' },
  { key: 'history', icon: 'time-outline', sub: 'Who changed what, and when' },
];

export default function MatterDesk() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { matter, error, run, busy } = useMatter(id);
  const home = () => router.navigate('/advocate-studio' as any);
  const go = (key: SectionKey) => router.push(`/advocate-studio/matter/${id}/${key}` as any);
  if (!matter) return <Screen title="Matter" error={error} onBack={home}>{error ? null : <Loading />}</Screen>;

  const next = matter.stages.find((s) => s.next);
  const erase = () => confirm('Erase this matter file?', 'The instructions, document text, facts, memorandum and history are erased and cannot be brought back. Consultation notes stay.', 'Erase', async () => {
    if (await run((token, rev) => studio<{ ok: boolean }>(token, 'DELETE', `/matters/${id}`, undefined, rev))) home();
  });
  const pill = (key: StageKey) => {
    const s = matter.stages.find((x) => x.key === key)!;
    if (s.done) return <Pill tone="good">Done</Pill>;
    return s.next ? <Pill tone="warn">Next</Pill> : <Pill>To do</Pill>;
  };

  return (
    <Screen title={matter.title} subtitle={matter.client_ref || undefined} error={error} onBack={home}>
      {!matter.is_owner ? <Card title="You are the reviewer"><P>You can read everything in this matter. You cannot change it. Record your review in the last step.</P></Card> : null}
      {next ? (
        <Card title={`Next: ${next.title}`} testID="studio-next">
          {next.blockers.length ? <Bullets items={next.blockers.slice(0, 4)} />
            : <P>{next.key === 'review' ? 'The file is ready for a second advocate to review.' : 'Continue with this step.'}</P>}
          <Btn title="Open this step" onPress={() => go(next.key)} testID="studio-open-next" />
        </Card>
      ) : <Card title="Reviewed and current"><P>Every step is done. If anything changes, the review goes out of date.</P><Btn title="Go to export" onPress={() => go('review')} /></Card>}
      <Card title="Steps">
        {matter.stages.map((s, i) => (
          <LinkRow key={s.key} title={`${i + 1}. ${SECTION_TITLES[s.key]}`} testID={`studio-step-${s.key}`} right={pill(s.key)} onPress={() => go(s.key)}
            sub={s.blockers.length ? `${s.blockers.length} thing${s.blockers.length > 1 ? 's' : ''} to do` : undefined} />
        ))}
      </Card>
      <Card title="Still unknown"><Bullets items={matter.gaps} /></Card>
      <Card title="Tools">
        {TOOLS.map((t) => <LinkRow key={t.key} icon={t.icon} title={SECTION_TITLES[t.key]} sub={t.sub} onPress={() => go(t.key)} testID={`studio-tool-${t.key}`} />)}
      </Card>
      {matter.is_owner ? <Btn kind="danger" title="Erase this matter file" busy={busy} onPress={erase} /> : null}
    </Screen>
  );
}
