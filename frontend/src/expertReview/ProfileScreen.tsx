/** A professional gives their credentials. A person checks them before anyone can choose this expert. */
import React, { useCallback, useEffect, useState } from 'react';
import { api, errorText, legalRoll, Btn, Card, Choice, Field, Loading, Notice, P, Page, Pill } from './kit';
import { ExpertLine, useWords } from './parts';
import type { Expert, Kind, MyExpert, Options } from './types';

const BLANK = { name: '', kind: 'legal' as Kind, title: '', since: '', registration: '', region: '' };

export function ProfileScreen() {
  const { L, fr, kind: kindName, region: regionName } = useWords();
  const [me, setMe] = useState<MyExpert | null | undefined>(undefined);
  const [options, setOptions] = useState<Options | null>(null);
  const [form, setForm] = useState(BLANK);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (change: Partial<typeof form>) => setForm((x) => ({ ...x, ...change }));

  useEffect(() => {
    Promise.all([api<{ expert: MyExpert | null }>('GET', '/experts/me'), api<Options>('GET', '/expert-reviews/options')])
      .then(([r, o]) => { setMe(r.expert); setOptions(o); setEditing(!r.expert); if (r.expert) set({ ...r.expert, since: String(r.expert.since) }); }).catch((e) => setError(errorText(e, fr)));
  }, [fr]);
  const save = async () => {
    setBusy(true); setError(null);
    try {
      const r = await api<{ expert: MyExpert }>('PUT', '/experts/me', { name: form.name, kind: form.kind, title: form.title, registration: form.registration, since: Number(form.since) || 0, region: form.region || options?.regions[0] || '' });
      setMe(r.expert); setEditing(false);
    } catch (e) { setError(errorText(e, fr)); } finally { setBusy(false); }
  };

  return (
    <Page title={L('Your credentials', 'Vos titres')} error={error}>
      {me === undefined && !error ? <Loading /> : null}
      {me && !editing ? (
        <Card title={me.name} right={<Pill tone={me.status === 'verified' ? 'good' : me.status === 'pending' ? 'info' : 'bad'}>{{ verified: L('Checked', 'Vérifié'), pending: L('Being checked', 'En vérification'), rejected: L('Not accepted', 'Non accepté') }[me.status]}</Pill>}>
          <P><ExpertLine expert={me} /></P>
          {me.registration ? <P muted>{me.registration}</P> : null}
          {me.status === 'verified' ? <P>{L('Your code for clients', 'Votre code pour les clients')}: <P bold>{me.code}</P></P> : null}
          {me.status === 'pending' ? <P>{L('We check every professional by hand. You can review once this is done.', 'Nous vérifions chaque professionnel à la main. Vous pourrez réviser ensuite.')}</P> : null}
          {me.status === 'rejected' && me.checked_note ? <P>{me.checked_note}</P> : null}
          <Btn kind="plain" title={L('Change my details', 'Modifier mes renseignements')} onPress={() => setEditing(true)} testID="expert-edit" />
        </Card>
      ) : null}
      {editing && options ? (
        <Card title={L('Tell us who you are', 'Dites-nous qui vous êtes')}>
          {me ? <Notice tone="warn">{L('Changing your details sends them to be checked again.', 'Toute modification sera vérifiée de nouveau.')}</Notice> : null}
          <Choice label={L('You review', 'Vous révisez')} value={form.kind} onChange={(kind) => set({ kind })} options={(['legal', 'hr', 'finance'] as const).map((k) => ({ value: k, label: kindName[k] }))} />
          <Field label={L('Full name', 'Nom complet')} value={form.name} onChangeText={(name) => set({ name })} maxLength={100} testID="expert-name" />
          <Field label={L('Title', 'Titre')} hint={form.kind === 'legal' ? L(`Example: ${legalRoll.title}`, 'Exemple : Avocate') : form.kind === 'hr' ? L('Example: Senior HR consultant', 'Exemple : Conseillère principale RH') : L('Example: Fractional CFO', 'Exemple : Directeur financier à temps partagé')} value={form.title} onChangeText={(title) => set({ title })} maxLength={80} testID="expert-title" />
          <Field label={L('Year you started to practise', 'Année de début d’exercice')} value={form.since} onChangeText={(since) => set({ since })} inputMode="numeric" maxLength={4} testID="expert-since" />
          {form.kind === 'legal' && legalRoll.note ? <Notice>{legalRoll.note}</Notice> : <Field label={form.kind === 'legal' ? L('Licence or enrolment number, and who issued it', 'Numéro de permis et organisme') : L('Professional registration, if any', 'Inscription professionnelle, le cas échéant')} value={form.registration} onChangeText={(registration) => set({ registration })} maxLength={120} testID="expert-registration" />}
          {form.kind === 'legal' && options.regions.length ? <Choice label={L('Licensed in', 'Permis valable en')} value={form.region || options.regions[0]} onChange={(region) => set({ region })} options={options.regions.map((r) => ({ value: r, label: regionName[r] ?? r }))} /> : null}
          <P muted>{L('Clients see your name, title, years and registration.', 'Les clients voient votre nom, titre, années et inscription.')}</P>
          <Btn title={L('Send to be checked', 'Envoyer pour vérification')} onPress={save} busy={busy} disabled={!form.name.trim() || !form.title.trim() || !/^\d{4}$/.test(form.since)} testID="expert-save" />
        </Card>
      ) : null}
      {options?.admin ? <ToCheck /> : null}
    </Page>
  );
}

type Waiting = Expert & { user_id: string; email: string };

/** For MSafe staff: credentials waiting for a person to check them. */
function ToCheck() {
  const { L, fr, kind: kindName } = useWords();
  const [rows, setRows] = useState<Waiting[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => { api<Waiting[]>('GET', '/admin/experts').then(setRows).catch((e) => setError(errorText(e, fr))); }, [fr]);
  useEffect(load, [load]);
  const decide = async (id: string, ok: boolean) => {
    try { await api('POST', `/admin/experts/${id}`, { ok, note: notes[id] ?? '' }); load(); } catch (e) { setError(errorText(e, fr)); }
  };
  return (
    <Card title={L('Credentials to check', 'Titres à vérifier')}>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {!rows.length ? <P muted>{L('None waiting.', 'Aucun en attente.')}</P> : null}
      {rows.map((e) => (
        <Card key={e.user_id} title={e.name}>
          <P>{kindName[e.kind]} · <ExpertLine expert={e} /></P>
          <P>{e.registration || L('No registration given', 'Aucune inscription fournie')}</P>
          <P muted>{e.email}</P>
          <Field label={L('How did you check?', 'Comment avez-vous vérifié ?')} hint={L('Example: found in the law society directory today', 'Exemple : trouvé aujourd’hui dans le répertoire du barreau')} value={notes[e.user_id] ?? ''} onChangeText={(t) => setNotes({ ...notes, [e.user_id]: t })} maxLength={500} />
          <Btn title={L('Credentials are right', 'Titres exacts')} disabled={!notes[e.user_id]?.trim()} onPress={() => decide(e.user_id, true)} />
          <Btn kind="danger" title={L('Do not accept', 'Refuser')} disabled={!notes[e.user_id]?.trim()} onPress={() => decide(e.user_id, false)} />
        </Card>
      ))}
    </Card>
  );
}
