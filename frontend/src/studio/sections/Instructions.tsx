import React, { useState } from 'react';
import { INDIAN_STATES } from '@/src/indianStates';
import type { MatterCtx } from '../useMatter';
import { todayIso } from '../dates';
import { Btn, Card, Choice, DateField, Field, Notice, P, Tick } from '../ui';

const ROLES = ['Petitioner', 'Respondent', 'Plaintiff', 'Defendant', 'Complainant', 'Accused', 'Appellant'].map((r) => ({ value: r, label: r }));

/** undefined means: something is typed, but it is not a date yet. */
type DateValue = string | null | undefined;

export function Instructions({ ctx }: { ctx: MatterCtx }) {
  const { matter, act, busy } = ctx;
  const own = matter.is_owner;
  const ins = matter.instructions;
  const [v, setV] = useState({
    client: ins.client || '', role: ins.role || '', opponent: ins.opponent || '', story: ins.story || '',
    objective: ins.objective || '', state: ins.state || '', forum: ins.forum || '', acknowledged: !!ins.acknowledged,
    incident_date: (ins.incident_date || null) as DateValue, transaction_date: (ins.transaction_date || null) as DateValue,
    assessment_date: (ins.assessment_date || (own ? todayIso() : null)) as DateValue,
  });
  const [stateQuery, setStateQuery] = useState('');
  const [saved, setSaved] = useState(false);
  // Changing what the client said takes the confirmation away until it is given again.
  const set = (patch: Partial<typeof v>) => { setSaved(false); setV((old) => ({ ...old, acknowledged: false, ...patch })); };

  const badDate = [v.incident_date, v.transaction_date, v.assessment_date].includes(undefined);
  const q = stateQuery.trim().toLowerCase();
  const states = q ? INDIAN_STATES.filter((s) => s.name.toLowerCase().includes(q)).slice(0, 6).map((s) => ({ value: s.name, label: s.name })) : [];
  const save = async () => { if (await act('PUT', '/instructions', v)) setSaved(true); };

  return (
    <>
      <Card title="Who and what">
        <Field label="Client's name" value={v.client} editable={own} onChangeText={(client) => set({ client })} maxLength={200} />
        <Choice label="You act for the" options={ROLES} value={v.role} disabled={!own} onChange={(role) => set({ role })} />
        <Field label="Other side" value={v.opponent} editable={own} onChangeText={(opponent) => set({ opponent })} maxLength={200} />
        <Field label="What the client says happened" hint="Use the client's own account. It is kept apart from facts shown by documents."
          multiline value={v.story} editable={own} onChangeText={(story) => set({ story })} maxLength={20000} />
        <Field label="What the client wants" multiline value={v.objective} editable={own} onChangeText={(objective) => set({ objective })} maxLength={4000} />
      </Card>
      <Card title="Where">
        {v.state ? <P>State: {v.state}</P> : null}
        {own ? <Field label={v.state ? 'Change the state' : 'State'} value={stateQuery} onChangeText={setStateQuery} placeholder="Type a few letters, then choose" /> : null}
        {states.length ? <Choice options={states} value={v.state} onChange={(state) => { set({ state }); setStateQuery(''); }} /> : null}
        <Field label="Court or forum, if known" value={v.forum} editable={own} onChangeText={(forum) => set({ forum })} maxLength={200} />
      </Card>
      <Card title="Which dates decide the law">
        <P muted>The law that applied on the day of the incident can differ from today's law. DHARA warns you when it does.</P>
        <DateField label="Date of the incident" value={v.incident_date} editable={own} onChange={(incident_date) => set({ incident_date })} hint="Leave empty if it is not confirmed." />
        <DateField label="Date of the transaction, if there was one" value={v.transaction_date} editable={own} onChange={(transaction_date) => set({ transaction_date })} />
        <DateField label="Date of this assessment" value={v.assessment_date} editable={own} onChange={(assessment_date) => set({ assessment_date })} />
      </Card>
      <Tick label="I confirm that these are the client's instructions." value={v.acknowledged} disabled={!own}
        onChange={(acknowledged) => set({ acknowledged })} />
      {own ? <Btn title="Save instructions" busy={busy} disabled={badDate} onPress={save} testID="studio-save-instructions" /> : null}
      {saved ? <Notice tone="good">Saved.</Notice> : null}
    </>
  );
}
