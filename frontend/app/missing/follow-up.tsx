/** Missing Person: after the police took it. FIR number, notes, and "found". */
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { openExternal } from '@/src/outbound';
import { daysMissing, formatDate } from '@/src/missing/model';
import { Body, Btn, Card, Gate, H1, H2, LinkRow, Notice, Page, TextBox, ui } from '@/src/missing/ui';
import { useMissing } from '@/src/missing/useMissing';
import { useVoiceTyping } from '@/src/missing/useVoiceTyping';

const stamp = (iso: string) => {
  const d = new Date(iso);
  return `${formatDate(d)}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export default function MissingFollowUpScreen() {
  const router = useRouter();
  const m = useMissing();
  const { answers, support, say, token, loading, patchSupport } = m;
  const voice = useVoiceTyping(token, m.voiceLang);
  const [editing, setEditing] = useState(false);
  const [fir, setFir] = useState('');
  const [officer, setOfficer] = useState('');
  const [note, setNote] = useState('');
  const f = support?.followUp ?? {};
  const days = daysMissing(answers);
  const phone = support?.station?.phone;
  const form = editing || !f.firNumber;

  const saveFir = () => {
    patchSupport({ followUp: { ...f, firNumber: fir.trim(), firOfficer: officer.trim(), firSavedAt: f.firSavedAt ?? new Date().toISOString() } });
    setEditing(false);
  };
  const addNote = () => {
    patchSupport({ followUp: { ...f, notes: [{ at: new Date().toISOString(), text: note.trim() }, ...(f.notes ?? [])] } });
    setNote('');
  };
  const back = () => (router.canGoBack() ? router.back() : router.replace('/missing'));

  return (
    <Page testID="missing-follow-up-screen" title={say('Follow up')} onBack={back} backTestID="missing-follow-up-back">
      <Gate loading={loading} signedIn={!!token} say={say}>
        <View>
          <H1>{answers.missing_name || say('Missing person')}</H1>
          {days !== null && <Body>{days === 0 ? say('Missing since today') : say(days === 1 ? 'Missing for 1 day' : 'Missing for {n} days', { n: days })}</Body>}
        </View>
        {!!voice.notice && <Notice>{say(voice.notice)}</Notice>}
        {form ? (
          <Card testID="missing-fir-form">
            <H2>{say('Save the FIR number')}</H2>
            <Body>{say('It is on your free copy of the FIR. You need it every time you call the police.')}</Body>
            <TextBox id="fir_number" label={say('FIR number')} say={say} value={fir} onChange={setFir} />
            <TextBox id="fir_officer" label={say('Officer in charge of the case')} say={say} voice={voice} value={officer} onChange={setOfficer} />
            <Btn testID="missing-fir-save" label={say('Save')} onPress={saveFir} disabled={!fir.trim()} />
          </Card>
        ) : (
          <Card testID="missing-fir-card">
            <View style={ui.between}>
              <View style={ui.flex}><Text style={ui.answerLabel}>{say('FIR number')}</Text><Text testID="missing-fir-number" style={ui.answerValue}>{f.firNumber}</Text></View>
              {!!f.firOfficer && <View style={ui.flex}><Text style={ui.answerLabel}>{say('Officer')}</Text><Text style={ui.answerValue}>{f.firOfficer}</Text></View>}
            </View>
            {!!answers.police_station && <View><Text style={ui.answerLabel}>{say('Police station')}</Text><Text style={ui.answerValue}>{answers.police_station}</Text></View>}
            <View style={ui.row}>
              {!!phone && <Btn testID="missing-call-station" icon="call" label={say('Call the station')} onPress={() => { openExternal(`tel:${phone.replace(/[^+\d]/g, '')}`).catch(() => {}); }} grow />}
              <Btn testID="missing-fir-edit" kind="light" icon="create-outline" label={say('Change')} onPress={() => { setFir(f.firNumber ?? ''); setOfficer(f.firOfficer ?? ''); setEditing(true); }} grow />
            </View>
          </Card>
        )}
        <LinkRow testID="missing-fir-photo" icon="camera-outline" title={say('Photo of the FIR')} sub={say(support?.firPhoto ? 'Saved. Tap to see it' : 'Keep a clear photo of the FIR copy here.')} onPress={() => router.push('/missing/attachments?for=fir')} />
        <Card>
          <H2>{say('Notes')}</H2>
          <Body>{say('Write down each call, each visit, and if someone saw {name}: where and when.')}</Body>
          <TextBox id="note" label={say('New note')} say={say} voice={voice} long value={note} onChange={setNote} />
          <Btn testID="missing-note-add" kind="light" icon="add" label={say('Add this note')} onPress={addNote} disabled={!note.trim()} />
          {(f.notes ?? []).map((n) => <View key={n.at} testID="missing-note" style={ui.answer}><Text style={ui.answerLabel}>{stamp(n.at)}</Text><Text style={ui.answerValue}>{n.text}</Text></View>)}
        </Card>
        <Card>
          <H2>{say('Ask the police for news')}</H2>
          <Body>{say('Call or visit every day or two. Give the FIR number and tell them anything new you have learned.')}</Body>
        </Card>
        <LinkRow testID="missing-follow-poster" icon="image-outline" title={say('Missing poster')} onPress={() => router.push('/missing/poster')} />
        <LinkRow testID="missing-follow-circle" icon="people-outline" title={say('Tell my circle')} sub={say('Ask people you trust to look for {name}')} onPress={() => router.push('/missing/circle')} />
        <LinkRow testID="missing-follow-letter" icon="document-text-outline" title={say('Open my complaint again')} onPress={() => router.push('/missing/result')} />
        <Btn testID="missing-found" kind="green" icon="heart" label={say('{name} is found')} onPress={() => router.push('/missing/found')} />
      </Gate>
    </Page>
  );
}
