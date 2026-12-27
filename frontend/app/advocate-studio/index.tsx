/** Advocate Studio: the list of matters. */
import React, { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '@/src/auth';
import { studio, type Matter, type MatterRow } from '@/src/studio/api';
import { Btn, Card, Field, LinkRow, Loading, Notice, P, Pill, Screen } from '@/src/studio/ui';

export default function StudioHome() {
  const router = useRouter();
  const { token } = useAuth();
  const [rows, setRows] = useState<MatterRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [ref, setRef] = useState('');
  const [busy, setBusy] = useState(false);

  useFocusEffect(useCallback(() => {
    if (!token) return;
    studio<MatterRow[]>(token, 'GET', '/matters').then((r) => { setRows(r); setError(null); }).catch((e) => setError(e.message));
  }, [token]));

  const open = (id: string) => router.push(`/advocate-studio/matter/${id}` as any);
  const create = async () => {
    if (!token || busy) return;
    setBusy(true); setError(null);
    try {
      const m = await studio<Matter>(token, 'POST', '/matters', { title, client_ref: ref || null });
      setAdding(false); setTitle(''); setRef('');
      open(m.id);
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  return (
    <Screen title="Advocate Studio" subtitle="Prepare a matter, step by step" error={error} onBack={() => router.navigate('/(tabs)/advocate' as any)}>
      <Card>
        <LinkRow icon="calendar-outline" title="Diary" sub="Tasks and hearings in all your matters" onPress={() => router.push('/advocate-studio/diary' as any)} testID="studio-diary" />
      </Card>
      {adding ? (
        <Card title="New matter">
          <Field label="Name of the matter" value={title} onChangeText={setTitle} placeholder="Example: Kumar v. Sharma, rent deposit" maxLength={200} />
          <Field label="Your file number, if any" value={ref} onChangeText={setRef} maxLength={200} />
          <Btn title="Start this matter" busy={busy} disabled={!title.trim()} onPress={create} testID="studio-create" />
          <Btn kind="link" title="Cancel" onPress={() => setAdding(false)} />
        </Card>
      ) : <Btn title="New matter" onPress={() => setAdding(true)} testID="studio-new" />}
      {!rows && !error ? <Loading /> : null}
      {rows?.length === 0 ? <Notice>No matters yet. Start one to add instructions, documents and facts.</Notice> : null}
      {rows?.length ? (
        <Card title="Your matters">
          {rows.map((m) => (
            <LinkRow key={m.id} icon="briefcase-outline" title={m.title} testID="studio-matter" onPress={() => open(m.id)}
              sub={`${m.client_ref ? `${m.client_ref}. ` : ''}${m.done} of ${m.total} steps done${m.next ? `. Next: ${m.next}` : ''}`}
              right={m.is_owner ? undefined : <Pill tone="info">For review</Pill>} />
          ))}
        </Card>
      ) : null}
      <P muted>DHARA helps you prepare. It does not give the legal opinion: you do.</P>
    </Screen>
  );
}
