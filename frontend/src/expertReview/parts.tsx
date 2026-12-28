/** The pieces that make a review look like a finished report: points, the 13-week table and the sign-off card. */
import React from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { day, theme, useL, Btn, P, Pill } from './kit';
import { LINES, MONEY_IN, type Expert, type Kind, type Line, type Point, type Review } from './types';

const c = theme.colors;
const f = theme.fonts;

export function useWords() {
  const { L, fr } = useL();
  const kind: Record<Kind, string> = { legal: L('Contract', 'Contrat'), hr: L('HR handbook', 'Guide RH'), finance: L('Cash flow', 'Trésorerie') };
  const state: Record<Review['state'], string> = {
    draft: L('Not sent yet', 'Pas encore envoyée'), sent: L('Waiting for the expert', 'En attente de l’expert'), accepted: L('Being reviewed', 'En cours de révision'),
    returned: L('Sent back to you', 'Renvoyée'), signed: L('Signed off', 'Approuvée'),
  };
  const line: Record<Line, string> = {
    receipts: L('Customer receipts', 'Encaissements clients'), other: L('Other income', 'Autres revenus'), payroll: L('Payroll', 'Paie'),
    rent: L('Rent and overheads', 'Loyer et frais'), suppliers: L('Supplier payments', 'Fournisseurs'),
  };
  const region: Record<string, string> = { 'CA-ON': L('Ontario', 'Ontario'), 'CA-FED': L('Federal', 'Fédéral') };
  return { L, fr, kind, state, line, region };
}

export function stateTone(state: Review['state']) {
  return ({ draft: 'plain', sent: 'info', accepted: 'info', returned: 'warn', signed: 'good' } as const)[state];
}

/** One recommended change: what it says now, and what it should say. */
export function PointView({ point, children }: { point: Point; children?: React.ReactNode }) {
  const { L } = useL();
  return (
    <View style={s.point} testID="review-point">
      <Text style={s.topic}>{point.topic}</Text>
      <View style={s.change}>
        <View style={[s.side, { backgroundColor: c.dangerBg }]}>
          <Text style={s.sideLabel}>{L('Now', 'Actuel')}</Text>
          <Text style={[s.sideText, { color: c.softRedText }]}>{point.current}</Text>
        </View>
        <Ionicons name="arrow-forward" size={16} color={c.muted} accessibilityElementsHidden />
        <View style={[s.side, { backgroundColor: c.successBg }]}>
          <Text style={s.sideLabel}>{L('Recommended', 'Recommandé')}</Text>
          <Text style={[s.sideText, { color: c.success }]}>{point.recommended}</Text>
        </View>
      </View>
      {point.why ? <P>{point.why}</P> : null}
      {point.law ? <Text style={s.small}>{point.law}</Text> : null}
      {point.quote ? <Text style={s.small}>“{point.quote}” ({L('page', 'page')} {point.page})</Text> : null}
      {children}
    </View>
  );
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((w) => w[0]).filter((_, i, a) => i === 0 || i === a.length - 1).join('').toUpperCase();

export function ExpertFace({ expert, signed }: { expert: Expert; signed?: boolean }) {
  return (
    <View style={s.face} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text style={s.faceText}>{initials(expert.name)}</Text>
      {signed ? <View style={s.check}><Ionicons name="checkmark" size={14} color="#fff" /></View> : null}
    </View>
  );
}

export function ExpertLine({ expert }: { expert: Expert }) {
  const { L } = useL();
  return <>{[expert.title, L(`Practising for ${expert.years} years`, `En exercice depuis ${expert.years} ans`)].join(' · ')}</>;
}

/** The named professional, once they have signed. */
export function SignoffCard({ review, fileName, onDownload, busy }: { review: Review; fileName: string; onDownload: () => void; busy: boolean }) {
  const { L } = useL();
  const by = review.signoff!;
  return (
    <View style={s.signoff} testID="review-signoff">
      <ExpertFace expert={by} signed={!!review.intact} />
      <View><Pill tone={review.intact ? 'good' : 'bad'}>{review.intact ? L('SIGNED OFF', 'APPROUVÉ') : L('NO LONGER VALID', 'PLUS VALIDE')}</Pill></View>
      <Text style={s.name} accessibilityRole="header">{by.name}</Text>
      <Text style={s.center}><ExpertLine expert={by} /></Text>
      {by.registration ? <Text style={s.center}>{L('Registration', 'Inscription')}: {by.registration}</Text> : null}
      <Text style={s.center}>{day(by.at)}</Text>
      {review.intact ? (
        <View style={s.file}>
          <Ionicons name="document-outline" size={18} color={c.darkGold} />
          <Text style={[s.sideText, { color: c.ink, flexShrink: 1 }]}>{fileName}</Text>
          <Btn kind="plain" title={L('Download', 'Télécharger')} onPress={onDownload} busy={busy} testID="review-download" />
        </View>
      ) : <P>{L('Something changed after this was signed. Ask the expert to sign again.', 'Un élément a changé après l’approbation. Demandez à l’expert de signer de nouveau.')}</P>}
    </View>
  );
}

// ── The 13-week table ────────────────────────────────────────────────────────

export type Grid = { opening: string; lines: Record<Line, string[]> };
export const emptyGrid = (weeks: number): Grid => ({ opening: '', lines: Object.fromEntries(LINES.map((l) => [l, Array(weeks).fill('')])) as Grid['lines'] });
/** "1,200.50" or "1 200,50" to a number. An empty box is 0; anything else that is not a number is NaN. */
export function toNumber(text: string): number {
  let t = text.replace(/[\s$₹\u00a0\u202f]/g, '');
  if (!t) return 0;
  if (/^-?\d+,\d{1,2}$/.test(t)) t = t.replace(',', '.');
  t = t.replace(/,/g, '');
  return /^-?\d+(\.\d*)?$/.test(t) ? Number(t) : NaN;
}

export function CashTable({ grid, onChange, currency }: { grid: Grid; onChange?: (g: Grid) => void; currency: string }) {
  const { L, fr, line } = useWords();
  const weeks = grid.lines.receipts.length;
  const locale = currency === 'INR' ? 'en-IN' : fr ? 'fr-CA' : 'en-CA';
  const show = (n: number) => (Number.isFinite(n) ? Math.round(n).toLocaleString(locale) : '?');
  const opening: number[] = [], net: number[] = [], closing: number[] = [];
  let have = toNumber(grid.opening);
  for (let i = 0; i < weeks; i++) {
    const change = LINES.reduce((sum, l) => sum + toNumber(grid.lines[l][i]) * (MONEY_IN.includes(l) ? 1 : -1), 0);
    opening.push(have); net.push(change); have += change; closing.push(have);
  }
  const low = Math.min(...closing);
  const lowWeek = closing.indexOf(low);
  const set = (l: Line, i: number, v: string) => onChange?.({ ...grid, lines: { ...grid.lines, [l]: grid.lines[l].map((x, k) => (k === i ? v : x)) } });
  const total = (label: string, values: number[], strong?: boolean) => ({ label, cells: values.map((v, i) => (
    <View key={i} style={[s.cell, strong && i === lowWeek && s.low]}><Text style={[s.num, strong && s.numStrong, v < 0 && { color: c.error }]}>{show(v)}</Text></View>)) });
  const rows: { label: string; cells: React.ReactNode[] }[] = [
    total(L('Opening cash', 'Encaisse au début'), opening),
    ...LINES.map((l) => ({ label: line[l], cells: grid.lines[l].map((v, i) => (
      <View key={i} style={s.cell}>
        {onChange ? (
          <TextInput value={v} onChangeText={(t) => set(l, i, t)} inputMode="decimal" placeholder="0" placeholderTextColor={c.muted}
            accessibilityLabel={`${line[l]}, ${L('week', 'semaine')} ${i + 1}`} style={[s.box, !Number.isFinite(toNumber(v)) && { borderColor: c.error }]} testID={`cash-${l}-${i + 1}`} />
        ) : <Text style={s.num}>{MONEY_IN.includes(l) ? '' : '-'}{show(toNumber(v))}</Text>}
      </View>)) })),
    total(L('Net movement', 'Variation nette'), net),
    total(L('Closing cash', 'Encaisse à la fin'), closing, true),
  ];
  return (
    <View style={{ gap: 8 }}>
      <View style={s.table}>
        <View style={s.labels}>
          <View style={[s.cell, s.labelCell]} />
          {rows.map((r) => <View key={r.label} style={[s.cell, s.labelCell]}><Text style={s.label} numberOfLines={2}>{r.label}</Text></View>)}
        </View>
        <ScrollView horizontal style={{ flex: 1 }} testID="cash-table">
          <View>
            <View style={s.tr}>{closing.map((_, i) => <View key={i} style={s.cell}><Text style={s.head}>{L('Wk', 'Sem.')} {i + 1}</Text></View>)}</View>
            {rows.map((r) => <View key={r.label} style={s.tr}>{r.cells}</View>)}
          </View>
        </ScrollView>
      </View>
      {Number.isFinite(low) ? <P bold>{L(`Low point: ${show(low)} ${currency} in week ${lowWeek + 1}`, `Creux : ${show(low)} ${currency} à la semaine ${lowWeek + 1}`)}</P> : null}
    </View>
  );
}

const s = StyleSheet.create({
  point: { gap: 6, paddingVertical: 12, borderTopWidth: 1, borderTopColor: c.border },
  topic: { fontFamily: f.bodySemiBold, fontSize: 14, color: c.ink },
  change: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  side: { flex: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  sideLabel: { fontFamily: f.body, fontSize: 11, color: c.muted },
  sideText: { fontFamily: f.bodyMedium, fontSize: 14, lineHeight: 19 },
  small: { fontFamily: f.body, fontSize: 12, lineHeight: 17, color: c.muted },
  signoff: { alignItems: 'center', gap: 8, backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: c.border, padding: 20 },
  face: { width: 72, height: 72, borderRadius: 36, backgroundColor: c.navy, alignItems: 'center', justifyContent: 'center' },
  faceText: { fontFamily: f.bodySemiBold, fontSize: 24, color: c.gold },
  check: { position: 'absolute', right: -2, bottom: -2, width: 26, height: 26, borderRadius: 13, backgroundColor: c.success, borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  name: { fontFamily: f.displayBold, fontSize: 22, color: c.ink, textAlign: 'center' },
  center: { fontFamily: f.body, fontSize: 13, lineHeight: 19, color: c.muted, textAlign: 'center' },
  file: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 10, borderTopWidth: 1, borderTopColor: c.border, paddingTop: 12, marginTop: 4, alignSelf: 'stretch' },
  table: { flexDirection: 'row', borderWidth: 1, borderColor: c.border, borderRadius: 10, overflow: 'hidden', backgroundColor: c.surface },
  labels: { width: 118, borderRightWidth: 1, borderRightColor: c.border, backgroundColor: c.surfaceSecondary },
  tr: { flexDirection: 'row' },
  cell: { width: 88, height: 46, justifyContent: 'center', paddingHorizontal: 4 },
  labelCell: { width: '100%', paddingHorizontal: 8 },
  label: { fontFamily: f.bodyMedium, fontSize: 12, lineHeight: 15, color: c.ink },
  head: { fontFamily: f.bodySemiBold, fontSize: 12, color: c.ink, textAlign: 'right', paddingRight: 6 },
  num: { fontFamily: f.body, fontSize: 13, color: c.ink, textAlign: 'right', paddingRight: 6 },
  numStrong: { fontFamily: f.bodySemiBold },
  low: { backgroundColor: c.goldSoft },
  box: { height: 38, borderWidth: 1, borderColor: c.fieldBorder, borderRadius: 7, paddingHorizontal: 6, fontFamily: f.body, fontSize: 13, color: c.ink, textAlign: 'right', backgroundColor: c.surface },
});
