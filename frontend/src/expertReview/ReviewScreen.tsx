/** One review, from the client's papers to the expert's sign-off. The same screen serves both people. */
import React, { useCallback, useEffect, useState } from 'react';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { api, confirm, errorText, routes, saveFile, uploadFile, Btn, Card, Choice, DateField, Field, LinkRow, Loading, Notice, P, Page, Pill, Row, Tick } from './kit';
import { CashTable, ExpertLine, PointView, SignoffCard, emptyGrid, stateTone, toNumber, useWords, type Grid } from './parts';
import { LINES, type Expert, type Line, type Options, type Point, type Review } from './types';

const TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain'];
interface Ctx { r: Review; options: Options; busy: boolean; act: (method: string, path: string, body?: unknown) => Promise<Review | null>; attach: (file: Parameters<typeof uploadFile>[2]) => Promise<void> }

export function ReviewScreen() {
  const { L, fr, kind, state } = useWords();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [r, setR] = useState<Review | null>(null);
  const [options, setOptions] = useState<Options | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const root = `/expert-reviews/${id}`;

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([api<Review>('GET', root), api<Options>('GET', '/expert-reviews/options')]);
    setR(a); setOptions(b);
  }, [root]);
  useFocusEffect(useCallback(() => { setR(null); setError(null); load().catch((e) => setError(errorText(e, fr))); }, [load, fr]));

  const run = async <T,>(work: () => Promise<T>): Promise<T | null> => {
    setBusy(true); setError(null);
    try { return await work(); } catch (e: any) {
      setError(errorText(e, fr));
      if (e?.status === 409) await load().catch(() => {});
      return null;
    } finally { setBusy(false); }
  };
  if (!r || !options) return <Page title={L('Review', 'Révision')} error={error}>{error ? null : <Loading />}</Page>;

  const act: Ctx['act'] = (method, path, body) => run(async () => { const next = await api<Review>(method, root + path, body, r.rev); if (next.id) setR(next); return next; });
  const ctx: Ctx = { r, options, busy, act, attach: async (file) => { await run(async () => setR(await uploadFile(root + '/document', r.rev, file))); } };
  const client = r.role === 'client';
  const editable = client && (r.state === 'draft' || r.state === 'returned');
  const ext = r.kind === 'finance' ? 'xlsx' : 'pdf';
  const fileName = `${r.title.replace(/[^\w\- ]/g, '').trim().replace(/ /g, '_') || 'review'}.${ext}`;
  const remove = async () => {
    if (!(await confirm(L('Delete this review and its papers? This cannot be undone.', 'Supprimer cette révision et ses documents ? C’est irréversible.')))) return;
    if (await run(() => api('DELETE', root))) router.replace(routes.list as any);
  };

  return (
    <Page title={r.title} error={error}>
      <Card title={kind[r.kind]} right={<Pill tone={stateTone(r.state)}>{state[r.state]}</Pill>}>
        <P><P muted>{L('Prepared for', 'Préparé pour')}: </P>{r.prepared_for}</P>
        {r.other_side ? <P><P muted>{L('Other side', 'Autre partie')}: </P>{r.other_side}</P> : null}
        {r.expert ? <P><P muted>{L('Expert', 'Expert')}: </P>{r.expert.name}, {r.expert.title}</P> : null}
        {!client ? <P><P muted>{L('Sent by', 'Envoyé par')}: </P>{r.client_name}</P> : null}
        {r.ask ? <P><P muted>{L('To look at', 'À examiner')}: </P>{r.ask}</P> : null}
        {!editable && r.document ? <Btn kind="plain" title={L(`Open ${r.document.name}`, `Ouvrir ${r.document.name}`)} busy={busy} onPress={() => run(() => saveFile(root + '/document', r.document!.name, r.document!.type))} testID="review-open-document" /> : null}
      </Card>

      {r.state === 'returned' ? <Notice tone="warn">{L('The expert sent this back', 'L’expert a renvoyé la demande')}: {r.returned_reason}</Notice> : null}
      {editable ? <Papers {...ctx} /> : null}
      {!editable && r.cash ? <Card title={L('13 weeks', '13 semaines')}><CashTable grid={fromCash(r)} currency={r.cash.currency} />{r.cash.assumptions ? <P>{L('Assumptions', 'Hypothèses')}: {r.cash.assumptions}</P> : null}</Card> : null}
      {editable && (r.document || r.cash) ? <><FirstLook r={r} approved={!!options.checklist_approved_by} /><ChooseExpert {...ctx} /></> : null}

      {client && (r.state === 'sent' || r.state === 'accepted') ? (
        <Card title={r.state === 'sent' ? L('Waiting for the expert', 'En attente de l’expert') : L('The expert is working on it', 'L’expert y travaille')}>
          <P>{r.state === 'sent' ? L('They first check for a conflict of interest. They see your papers only after they accept.', 'L’expert vérifie d’abord les conflits d’intérêts. Il ne voit vos documents qu’après avoir accepté.') : L('You will see the advice here once it is signed off.', 'Vous verrez les conseils ici une fois approuvés.')}</P>
          <Btn kind="plain" title={L('Take it back', 'Reprendre la demande')} busy={busy} onPress={() => act('POST', '/withdraw')} testID="review-withdraw" />
        </Card>
      ) : null}
      {!client && r.state === 'sent' ? <Accept ctx={ctx} onReturned={() => router.replace(routes.list as any)} /> : null}
      {!client && r.state === 'accepted' ? <Work ctx={ctx} onReturned={() => router.replace(routes.list as any)} /> : null}

      {r.state === 'signed' && r.signoff ? (
        <>
          <Card title={L('Summary', 'Résumé')}><P>{r.note}</P></Card>
          <Card title={L('Recommended changes', 'Changements recommandés')}>{r.rows.length ? r.rows.map((p) => <PointView key={p.id} point={p} />) : <P>{L('No changes recommended.', 'Aucun changement recommandé.')}</P>}</Card>
          <SignoffCard review={r} fileName={fileName} busy={busy} onDownload={() => run(() => saveFile(root + '/report', fileName, ext === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'))} />
          {!client ? <Btn kind="plain" title={L('Reopen and remove my sign-off', 'Rouvrir et retirer mon approbation')} busy={busy} onPress={() => act('POST', '/reopen')} testID="review-reopen" /> : null}
        </>
      ) : null}
      {client ? <Btn kind="danger" title={L('Delete this review', 'Supprimer cette révision')} busy={busy} onPress={remove} testID="review-delete" /> : null}
    </Page>
  );
}

// ── The client ───────────────────────────────────────────────────────────────

function fromCash(r: Review): Grid {
  return { opening: String(r.cash!.opening), lines: Object.fromEntries(LINES.map((l) => [l, r.cash!.lines[l].map((v) => (v ? String(v) : ''))])) as Grid['lines'] };
}

function Papers({ r, options, busy, act, attach }: Ctx) {
  const { L } = useWords();
  if (r.kind === 'finance') return <CashForm r={r} options={options} busy={busy} act={act} attach={attach} />;
  const pick = async () => {
    const got = await DocumentPicker.getDocumentAsync({ multiple: false, copyToCacheDirectory: true, type: TYPES });
    if (!got.canceled && got.assets[0]) await attach(got.assets[0]);
  };
  const d = r.document;
  return (
    <Card title={r.kind === 'legal' ? L('1. Add the contract', '1. Ajouter le contrat') : L('1. Add the handbook', '1. Ajouter le guide')}>
      {d ? <P bold>{d.name}</P> : <P>{L('PDF, Word, text or a photo, up to 15 MB.', 'PDF, Word, texte ou photo, jusqu’à 15 Mo.')}</P>}
      {d && d.pages_read < d.pages ? <Notice tone="warn">{L(`Only ${d.pages_read} of ${d.pages} pages could be read here, so the first look is incomplete. The expert gets the whole file.`, `Seulement ${d.pages_read} page(s) sur ${d.pages} ont pu être lues ici. Le premier examen est incomplet, mais l’expert reçoit tout le fichier.`)}</Notice> : null}
      <Btn kind={d ? 'plain' : 'main'} title={d ? L('Replace the file', 'Remplacer le fichier') : L('Choose a file', 'Choisir un fichier')} onPress={pick} busy={busy} testID="review-pick" />
    </Card>
  );
}

function CashForm({ r, options, busy, act }: Ctx) {
  const { L, line } = useWords();
  const [grid, setGrid] = useState<Grid>(() => (r.cash ? fromCash(r) : emptyGrid(options.weeks)));
  const [start, setStart] = useState(r.cash?.start ?? '');
  const [assumptions, setAssumptions] = useState(r.cash?.assumptions ?? '');
  const [fillLine, setFillLine] = useState<Line>('receipts');
  const [fill, setFill] = useState('');
  const numbers = [grid.opening, ...LINES.flatMap((l) => grid.lines[l])].map(toNumber);
  const wrong = numbers.some((n) => !Number.isFinite(n));
  const save = () => act('PUT', '/cash', { opening: toNumber(grid.opening), start, assumptions, lines: Object.fromEntries(LINES.map((l) => [l, grid.lines[l].map(toNumber)])) });
  return (
    <Card title={L('1. Fill in the 13 weeks', '1. Remplir les 13 semaines')}>
      <Field label={L(`Cash in the bank today (${options.currency})`, `Encaisse aujourd’hui (${options.currency})`)} value={grid.opening} onChangeText={(opening) => setGrid({ ...grid, opening })} inputMode="decimal" testID="cash-opening" />
      <DateField label={L('First day of week 1 (optional)', 'Premier jour de la semaine 1 (facultatif)')} value={start} onChange={(d) => setStart(d ?? '')} />
      <Choice label={L('Fill a whole line with the same amount', 'Remplir une ligne avec le même montant')} value={fillLine} onChange={setFillLine} options={LINES.map((l) => ({ value: l, label: line[l] }))} />
      <Field label={L('Amount every week', 'Montant chaque semaine')} value={fill} onChangeText={setFill} inputMode="decimal" testID="cash-fill" />
      <Btn kind="plain" title={L('Fill the line', 'Remplir la ligne')} disabled={!fill.trim() || !Number.isFinite(toNumber(fill))} testID="cash-fill-go"
        onPress={() => { setGrid({ ...grid, lines: { ...grid.lines, [fillLine]: grid.lines[fillLine].map(() => fill.trim()) } }); setFill(''); }} />
      <P muted>{L('Then change any single week. Type money going out without a minus.', 'Modifiez ensuite une semaine au besoin. Entrez les sorties sans signe moins.')}</P>
      <CashTable grid={grid} onChange={setGrid} currency={options.currency} />
      <Field label={L('What are you assuming?', 'Quelles sont vos hypothèses ?')} hint={L('Example: customers pay after 45 days', 'Exemple : les clients paient après 45 jours')} value={assumptions} onChangeText={setAssumptions} multiline maxLength={2000} testID="cash-assumptions" />
      <Btn title={L('Save the table', 'Enregistrer le tableau')} busy={busy} disabled={wrong} onPress={save} testID="cash-save" />
    </Card>
  );
}

function FirstLook({ r, approved }: { r: Review; approved: boolean }) {
  const { L } = useWords();
  return (
    <Card title={L('2. First look by the checklist', '2. Premier examen par la liste de contrôle')} testID="first-look">
      <Notice tone="warn">{L('No professional has checked this yet. It can miss things or be wrong.', 'Aucun professionnel n’a encore vérifié ceci. Des erreurs ou des oublis sont possibles.')}{approved ? '' : ` ${L('The checklist itself is a starter version.', 'La liste elle-même est une version de départ.')}`}</Notice>
      {r.rows.length ? r.rows.map((p) => <PointView key={p.id} point={p} />) : <P>{L('The checklist found nothing to change.', 'La liste n’a rien trouvé à changer.')}</P>}
    </Card>
  );
}

function ChooseExpert({ r, options, busy, act }: Ctx) {
  const { L, fr } = useWords();
  const listed = options.listed.includes(r.kind);
  const [experts, setExperts] = useState<Expert[] | null>(null);
  const [picked, setPicked] = useState<Expert | null>(null);
  const [code, setCode] = useState('');
  const [agree, setAgree] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (listed) api<Expert[]>('GET', `/experts?kind=${r.kind}&region=${r.region}`).then(setExperts).catch((e) => setError(errorText(e, fr)));
  }, [listed, r.kind, r.region, fr]);
  const find = () => { setError(null); api<Expert>('GET', `/experts/code/${encodeURIComponent(code.trim())}`).then(setPicked).catch((e) => setError(e?.status === 404 ? L('No checked expert has that code.', 'Aucun expert vérifié n’a ce code.') : errorText(e, fr))); };
  return (
    <Card title={L('3. Choose who signs it off', '3. Choisir qui l’approuve')}>
      {listed ? null : <P>{L('Advocates may not be listed here. Ask your own advocate for their code.', 'Les avocats ne peuvent pas être inscrits ici. Demandez le code à votre avocat.')}</P>}
      {picked ? (
        <LinkRow icon="ribbon-outline" title={picked.name} sub={expertSub(picked, L)} right={<Pill tone="good">{L('Chosen', 'Choisi')}</Pill>} onPress={() => setPicked(null)} testID="expert-picked" />
      ) : (
        <>
          {listed && experts?.length === 0 ? <P muted>{L('No checked experts are listed yet.', 'Aucun expert vérifié n’est encore inscrit.')}</P> : null}
          {experts?.map((e) => <LinkRow key={e.code} icon="person-outline" title={e.name} sub={expertSub(e, L)} onPress={() => setPicked(e)} testID={`expert-${e.code}`} />)}
          <Field label={L('Expert’s code', 'Code de l’expert')} value={code} onChangeText={setCode} autoCapitalize="characters" keyboardType="visible-password" maxLength={20} testID="expert-code" />
          <Btn kind="plain" title={L('Find this expert', 'Trouver cet expert')} disabled={!code.trim()} onPress={find} testID="expert-find" />
        </>
      )}
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <Tick label={L('I agree to share these papers with this expert for this review.', 'J’accepte de partager ces documents avec cet expert pour cette révision.')} value={agree} onChange={setAgree} />
      <Btn title={L('Send to the expert', 'Envoyer à l’expert')} busy={busy} disabled={!picked || !agree} onPress={() => act('POST', '/send', { code: picked!.code, consent: agree })} testID="review-send" />
    </Card>
  );
}
const expertSub = (e: Expert, L: (en: string, fr: string) => string) => [e.title, L(`Practising for ${e.years} years`, `En exercice depuis ${e.years} ans`), e.registration].filter(Boolean).join(' · ');

// ── The expert ───────────────────────────────────────────────────────────────

function SendBack({ ctx, onReturned }: { ctx: Ctx; onReturned: () => void }) {
  const { L } = useWords();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!open) return <Btn kind="link" title={L('Send it back', 'Renvoyer la demande')} onPress={() => setOpen(true)} testID="review-back" />;
  return (
    <>
      <Field label={L('Tell the client why, or what you need', 'Dites au client pourquoi, ou ce qu’il vous faut')} value={reason} onChangeText={setReason} multiline maxLength={1000} testID="review-back-reason" />
      <Btn kind="danger" title={L('Send back to the client', 'Renvoyer au client')} busy={ctx.busy} disabled={!reason.trim()} onPress={async () => { if (await ctx.act('POST', '/return', { text: reason })) onReturned(); }} testID="review-back-go" />
    </>
  );
}

function Accept({ ctx, onReturned }: { ctx: Ctx; onReturned: () => void }) {
  const { L } = useWords();
  const [clear, setClear] = useState(false);
  return (
    <Card title={L('Can you take this on?', 'Pouvez-vous l’accepter ?')}>
      <P>{L('Check the names above first. The papers open after you accept.', 'Vérifiez d’abord les noms ci-dessus. Les documents s’ouvrent après votre acceptation.')}</P>
      <Tick label={L('I have no conflict of interest, and this is within my licence and skill.', 'Je n’ai aucun conflit d’intérêts, et ceci relève de mon permis et de mes compétences.')} value={clear} onChange={setClear} />
      <Btn title={L('Accept', 'Accepter')} busy={ctx.busy} disabled={!clear} onPress={() => ctx.act('POST', '/accept', { yes: clear })} testID="review-accept" />
      <SendBack ctx={ctx} onReturned={onReturned} />
    </Card>
  );
}

const NEW = { topic: '', current: '', recommended: '', why: '' };

function PointForm({ start, ctx, path, method, onDone }: { start: typeof NEW; ctx: Ctx; path: string; method: 'POST' | 'PUT'; onDone: () => void }) {
  const { L } = useWords();
  const [v, setV] = useState(start);
  const ready = v.topic.trim() && v.current.trim() && v.recommended.trim();
  return (
    <>
      <Field label={L('About', 'Sujet')} value={v.topic} onChangeText={(topic) => setV({ ...v, topic })} maxLength={120} testID="point-topic" />
      <Field label={L('What it says now', 'Ce qui est écrit')} value={v.current} onChangeText={(current) => setV({ ...v, current })} maxLength={400} testID="point-current" />
      <Field label={L('What you recommend', 'Ce que vous recommandez')} value={v.recommended} onChangeText={(recommended) => setV({ ...v, recommended })} maxLength={400} testID="point-recommended" />
      <Field label={L('Why (optional)', 'Pourquoi (facultatif)')} value={v.why} onChangeText={(why) => setV({ ...v, why })} multiline maxLength={1000} />
      <Row>
        <Btn title={L('Save point', 'Enregistrer')} busy={ctx.busy} disabled={!ready} onPress={async () => { if (await ctx.act(method, path, v)) onDone(); }} testID="point-save" />
        <Btn kind="link" title={L('Cancel', 'Annuler')} onPress={onDone} />
      </Row>
    </>
  );
}

function Work({ ctx, onReturned }: { ctx: Ctx; onReturned: () => void }) {
  const { L } = useWords();
  const { r, act, busy } = ctx;
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState(r.note);
  const [sure, setSure] = useState(false);
  const decide = (p: Point, decision: 'keep' | 'leave_out') => act('POST', `/points/${p.id}/decide`, { decision });
  const unsaved = note.trim() !== r.note;
  return (
    <>
      <Card title={L('1. Decide every point', '1. Trancher chaque point')}>
        <P muted>{L('The checklist wrote these. Keep, correct or leave out each one.', 'La liste de contrôle a rédigé ces points. Gardez, corrigez ou retirez chacun.')}</P>
        {r.rows.map((p) => editing === p.id ? (
          <PointForm key={p.id} start={p} ctx={ctx} method="PUT" path={`/points/${p.id}`} onDone={() => setEditing(null)} />
        ) : (
          <PointView key={p.id} point={p}>
            <Row>
              <Btn kind={p.decision === 'keep' ? 'main' : 'plain'} title={p.decision === 'keep' ? L('Kept', 'Gardé') : L('Keep', 'Garder')} disabled={busy} onPress={() => decide(p, 'keep')} testID="point-keep" />
              <Btn kind="plain" title={L('Correct', 'Corriger')} disabled={busy} onPress={() => setEditing(p.id)} testID="point-edit" />
              <Btn kind={p.decision === 'leave_out' ? 'main' : 'plain'} title={p.decision === 'leave_out' ? L('Left out', 'Retiré') : L('Leave out', 'Retirer')} disabled={busy} onPress={() => decide(p, 'leave_out')} testID="point-leave" />
            </Row>
          </PointView>
        ))}
        {editing === 'new' ? <PointForm start={NEW} ctx={ctx} method="POST" path="/points" onDone={() => setEditing(null)} /> : <Btn kind="plain" title={L('Add a point', 'Ajouter un point')} onPress={() => setEditing('new')} testID="point-add" />}
      </Card>
      <Card title={L('2. Write your summary', '2. Rédiger votre résumé')}>
        <Field label={L('Your advice in a few sentences', 'Vos conseils en quelques phrases')} value={note} onChangeText={setNote} multiline maxLength={6000} testID="review-note" />
        <Btn kind="plain" title={L('Save summary', 'Enregistrer le résumé')} busy={busy} disabled={!unsaved} onPress={() => act('PUT', '/note', { text: note })} testID="review-note-save" />
      </Card>
      <Card title={L('3. Sign off', '3. Approuver')}>
        {r.to_do.includes('undecided') ? <Notice>{L('Some points still need your decision.', 'Certains points attendent votre décision.')}</Notice> : null}
        {r.to_do.includes('note') || unsaved ? <Notice>{L('Save your summary first.', 'Enregistrez d’abord votre résumé.')}</Notice> : null}
        <Tick label={L('I reviewed the papers myself and I take professional responsibility for this advice.', 'J’ai révisé les documents moi-même et j’assume la responsabilité professionnelle de ces conseils.')} value={sure} onChange={setSure} />
        <Btn title={L('Sign off in my name', 'Approuver en mon nom')} busy={busy} disabled={!sure || unsaved || r.to_do.length > 0} onPress={() => act('POST', '/sign', { yes: sure })} testID="review-sign" />
        <SendBack ctx={ctx} onReturned={onReturned} />
      </Card>
    </>
  );
}
