/** Missing Person: the person's own details, and which police station. */
import { useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import { firstOpenStep } from '@/src/missing/model';
import { currentPoint, NO_LOCATION } from '@/src/missing/PlaceBox';
import { Body, Btn, Card, Gate, H1, H2, Notice, Page, TextBox, Tick, ui } from '@/src/missing/ui';
import { useMissing } from '@/src/missing/useMissing';
import { useVoiceTyping } from '@/src/missing/useVoiceTyping';
import { fetchNearbyPlaces, type NearbyPlace } from '@/src/women/api';

const km = (m: number | null) => (m === null ? '' : m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);

export default function MissingStationScreen() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  const router = useRouter();
  const m = useMissing();
  const { answers, support, say, token, user, loading, patch, patchSupport } = m;
  const voice = useVoiceTyping(token, m.voiceLang);
  const [list, setList] = useState<NearbyPlace[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  // Name and mobile come from the profile once; the person can change them.
  const filled = useRef(false);
  useEffect(() => {
    if (loading || !user || filled.current) return;
    filled.current = true;
    const change: Record<string, string> = {};
    if (answers.reporter_name === undefined && user.name) change.reporter_name = user.name;
    if (answers.reporter_mobile === undefined && user.phone) change.reporter_mobile = user.phone;
    if (Object.keys(change).length) patch(change);
  }, [loading, user, answers, patch]);

  const near = async (point: { latitude: number; longitude: number }) => {
    if (!token) return;
    setBusy(true); setNote('');
    try {
      const found = (await fetchNearbyPlaces('police', point.latitude, point.longitude, token))
        .sort((a, b) => (a.distance_meters ?? 1e9) - (b.distance_meters ?? 1e9)).slice(0, 4);
      setList(found);
      if (!found.length) setNote('No police station was found near there. Please type its name.');
    } catch { setNote('The list of police stations could not be opened. Please type the name.'); }
    finally { setBusy(false); }
  };
  const nearMe = async () => {
    setBusy(true); setNote('');
    try { await near(await currentPoint()); } catch { setNote(NO_LOCATION); } finally { setBusy(false); }
  };
  const asked = useRef(false);
  useEffect(() => {
    if (loading || asked.current || !support?.location) return;
    asked.current = true;
    void near(support.location);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, support?.location]);

  const setName = (name: string, phone?: string | null) => { patch({ police_station: name }); patchSupport({ station: name ? { name, phone } : undefined }); };
  const back = () => (router.canGoBack() ? router.back() : router.replace('/missing/choose'));
  const go = () => {
    const open = firstOpenStep(answers, !!support?.location);
    if (from === 'check') back();
    else router.push((open ? `/missing/interview?step=${open}` : '/missing/check') as never);
  };

  return (
    <Page testID="missing-station-screen" title={say('Your complaint draft')} onBack={back} backTestID="missing-station-back"
      footer={!!token && !loading && (from === 'check'
        ? <Btn testID="missing-station-next" label={say('Done')} onPress={go} grow />
        : <><Btn testID="missing-step-back" kind="light" icon="chevron-back" label={say('Back')} onPress={back} /><Btn testID="missing-station-next" label={say('Check my answers')} onPress={go} grow /></>)}>
      <Gate loading={loading} signedIn={!!token} say={say}>
        <View><H1>{say('Which police station?')}</H1><Body>{say('You can go to any station. They must take your complaint, even if it is not their area.')}</Body></View>
        {!!voice.notice && <Notice>{say(voice.notice)}</Notice>}
        <Card>
          <TextBox id="police_station" label={say('Police station')} say={say} voice={voice} value={answers.police_station ?? ''} onChange={(v) => setName(v)} />
          <Btn testID="missing-stations-near" kind="light" icon="locate" label={say('Stations near me')} onPress={nearMe} busy={busy} />
          {!!note && <Notice testID="missing-station-note">{say(note)}</Notice>}
          {list.map((p, i) => <Tick key={p.place_id} testID={`missing-station-${i}`} on={answers.police_station === p.name}
            label={[p.name, km(p.distance_meters), p.address].filter(Boolean).join('\n')} onPress={() => setName(p.name, p.phone)} />)}
        </Card>
        <Card>
          <H2>{say('Your details')}</H2>
          <Body>{say('The police will use these to reach you.')}</Body>
          <TextBox id="reporter_name" label={say('Your name')} say={say} voice={voice} value={answers.reporter_name ?? ''} onChange={(v) => patch({ reporter_name: v })} />
          <TextBox id="reporter_mobile" label={say('Your mobile number')} say={say} number value={answers.reporter_mobile ?? ''} onChange={(v) => patch({ reporter_mobile: v })} />
          <TextBox id="reporter_address" label={say('Your address')} say={say} voice={voice} value={answers.reporter_address ?? ''} onChange={(v) => patch({ reporter_address: v })} />
        </Card>
        <View style={ui.flex} />
      </Gate>
    </Page>
  );
}
