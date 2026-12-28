/** Expert reviews: start one, and see the ones you sent or were sent. */
import React, { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { api, errorText, routes, Btn, Card, Choice, Field, LinkRow, Loading, Notice, P, Page, Pill } from './kit';
import { stateTone, useWords } from './parts';
import type { Kind, Options, Review, ReviewRow } from './types';

const ICON = { legal: 'document-text-outline', hr: 'people-outline', finance: 'bar-chart-outline' } as const;

export function ListScreen() {
  const { L, fr, kind: kindName, state: stateName, region: regionName } = useWords();
  const router = useRouter();
  const [rows, setRows] = useState<ReviewRow[] | null>(null);
  const [options, setOptions] = useState<Options | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind | null>(null);
  const [form, setForm] = useState({ title: '', prepared_for: '', other_side: '', ask: '', party: null as 'supplier' | 'buyer' | null, region: '' });
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<typeof form>) => setForm((x) => ({ ...x, ...change }));

  useFocusEffect(useCallback(() => {
    Promise.all([api<ReviewRow[]>('GET', '/expert-reviews'), api<Options>('GET', '/expert-reviews/options')])
      .then(([r, o]) => { setRows(r); setOptions(o); setError(null); }).catch((e) => setError(errorText(e, fr)));
  }, [fr]));

  const create = async () => {
    setBusy(true); setError(null);
    try {
      const r = await api<Review>('POST', '/expert-reviews', { ...form, region: form.region || options?.regions[0] || '', kind, lang: fr ? 'fr' : 'en' });
      setKind(null); set({ title: '', prepared_for: '', other_side: '', ask: '' });
      router.push(routes.review(r.id) as any);
    } catch (e) { setError(errorText(e, fr)); } finally { setBusy(false); }
  };
  const list = (role: ReviewRow['role'], title: string) => {
    const some = (rows ?? []).filter((r) => r.role === role);
    return some.length ? (
      <Card title={title}>
        {some.map((r) => <LinkRow key={r.id} icon={ICON[r.kind]} title={r.title} sub={`${kindName[r.kind]} · ${r.prepared_for}`} testID={`review-${r.id}`}
          right={<Pill tone={stateTone(r.state)}>{role === 'expert' && r.state === 'sent' ? L('New', 'Nouveau') : stateName[r.state]}</Pill>} onPress={() => router.push(routes.review(r.id) as any)} />)}
      </Card>
    ) : null;
  };

  return (
    <Page title={L('Expert reviews', 'Révisions par un expert')} error={error}>
      <P>{L('A checklist takes a first look. Then a professional you choose checks it, corrects it and signs it off in their own name.', 'Une liste de contrôle fait un premier examen. Un professionnel de votre choix le vérifie, le corrige et l’approuve en son nom.')}</P>
      {!options && !error ? <Loading /> : null}
      {options && !kind ? (
        <Card title={L('Start a review', 'Commencer une révision')}>
          <LinkRow icon={ICON.legal} title={L('Contract review', 'Révision de contrat')} sub={L('Payment, liability, renewal and other terms', 'Paiement, responsabilité, renouvellement et autres clauses')} onPress={() => setKind('legal')} testID="new-legal" />
          <LinkRow icon={ICON.hr} title={L('HR handbook review', 'Révision du guide RH')} sub={L('Overtime, harassment, safety and leave policies', 'Heures supplémentaires, harcèlement, sécurité et congés')} onPress={() => setKind('hr')} testID="new-hr" />
          <LinkRow icon={ICON.finance} title={L('Cash flow review', 'Révision de trésorerie')} sub={L('13 weeks of money in and out', '13 semaines d’entrées et de sorties')} onPress={() => setKind('finance')} testID="new-finance" />
        </Card>
      ) : null}
      {options && kind ? (
        <Card title={kindName[kind]}>
          <Field label={L('Name of the review', 'Nom de la révision')} value={form.title} onChangeText={(title) => set({ title })} maxLength={160} testID="review-title" />
          <Field label={L('Prepared for (person or business)', 'Préparé pour (personne ou entreprise)')} value={form.prepared_for} onChangeText={(prepared_for) => set({ prepared_for })} maxLength={160} testID="review-for" />
          {kind === 'legal' ? (
            <>
              <Field label={L('Who is on the other side?', 'Qui est l’autre partie ?')} hint={L('The expert needs this to check for a conflict of interest.', 'L’expert en a besoin pour vérifier les conflits d’intérêts.')} value={form.other_side} onChangeText={(other_side) => set({ other_side })} maxLength={160} testID="review-other" />
              <Choice label={L('In this contract, you are the', 'Dans ce contrat, vous êtes le')} value={form.party} onChange={(party) => set({ party })}
                options={[{ value: 'supplier', label: L('Supplier', 'Fournisseur') }, { value: 'buyer', label: L('Customer', 'Client') }]} />
            </>
          ) : null}
          {kind !== 'finance' && options.regions.length ? (
            <Choice label={L('Which law applies?', 'Quel droit s’applique ?')} value={form.region || options.regions[0]} onChange={(region) => set({ region })} options={options.regions.map((r) => ({ value: r, label: regionName[r] ?? r }))} />
          ) : null}
          <Field label={L('What should the expert look at? (optional)', 'Que doit examiner l’expert ? (facultatif)')} value={form.ask} onChangeText={(ask) => set({ ask })} multiline maxLength={2000} testID="review-ask" />
          <Btn title={L('Continue', 'Continuer')} onPress={create} busy={busy} disabled={!form.title.trim() || !form.prepared_for.trim() || (kind === 'legal' && !form.party)} testID="review-create" />
          <Btn kind="link" title={L('Cancel', 'Annuler')} onPress={() => setKind(null)} />
        </Card>
      ) : null}
      {list('expert', L('For you to review', 'À réviser par vous'))}
      {list('client', L('Your reviews', 'Vos révisions'))}
      {options ? (
        <Card>
          <LinkRow icon="ribbon-outline" title={L('I am a professional', 'Je suis un professionnel')} sub={L('Give your credentials to review for others', 'Donnez vos titres pour réviser pour d’autres')} onPress={() => router.push(routes.profile as any)} testID="review-profile" />
        </Card>
      ) : null}
      <Notice>{L('The expert is responsible for the advice, not this app. Agree on any fee directly with them. No payment is taken here.', 'L’expert est responsable de ses conseils, pas cette application. Convenez des honoraires directement avec lui. Aucun paiement n’est pris ici.')}</Notice>
    </Page>
  );
}
