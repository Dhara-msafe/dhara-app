/** Tasks and hearings across every matter. */
import React, { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '@/src/auth';
import { studio, type DiaryRow } from '@/src/studio/api';
import { longDate, todayIso } from '@/src/studio/dates';
import { Card, LinkRow, Loading, Notice, P, Pill, Screen } from '@/src/studio/ui';

export default function Diary() {
  const router = useRouter();
  const { token } = useAuth();
  const [rows, setRows] = useState<DiaryRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useFocusEffect(useCallback(() => {
    if (!token) return;
    studio<{ items: DiaryRow[] }>(token, 'GET', '/diary').then((r) => { setRows(r.items); setError(null); }).catch((e) => setError(e.message));
  }, [token]));

  const today = todayIso();
  const open = (r: DiaryRow) => r.state !== 'done';
  const groups: [string, DiaryRow[]][] = rows ? [
    ['Confirm again', rows.filter((r) => r.state === 'reconfirm')],
    ['Task date passed', rows.filter((r) => r.type === 'task' && r.state === 'confirmed' && r.date < today)],
    ['Today', rows.filter((r) => r.state !== 'reconfirm' && open(r) && r.date === today)],
    ['Coming up', rows.filter((r) => r.state !== 'reconfirm' && open(r) && r.date > today)],
    ['Done and past', rows.filter((r) => r.state === 'done' || (r.type === 'hearing' && r.date < today)).reverse()],
  ] : [];

  return (
    <Screen title="Diary" error={error} onBack={() => router.navigate('/advocate-studio' as any)}>
      <Notice tone="warn">DHARA is not connected to any court. These are dates you typed. Check the cause list and the order itself.</Notice>
      {!rows && !error ? <Loading /> : null}
      {rows?.length === 0 ? <P>No tasks or hearings yet. Add them in a matter, under Orders and tasks.</P> : null}
      {groups.filter(([, items]) => items.length).map(([title, items]) => (
        <Card key={title} title={title}>
          {items.map((r) => (
            <LinkRow key={`${r.type}-${r.id}`} icon={r.type === 'hearing' ? 'business-outline' : 'checkbox-outline'}
              title={`${longDate(r.date)}: ${r.title}`} sub={`${r.matter}${r.detail ? `. ${r.detail}` : ''}`}
              right={<Pill tone={r.type === 'hearing' ? 'info' : 'plain'}>{r.type === 'hearing' ? 'Hearing' : 'Task'}</Pill>}
              onPress={() => router.push(`/advocate-studio/matter/${r.matter_id}/orders` as any)} />
          ))}
        </Card>
      ))}
    </Screen>
  );
}
