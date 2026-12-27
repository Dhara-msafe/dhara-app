/** Missing Person: every answer on one page, each part can be changed. */
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { translate } from '@/src/lang/translate';
import { answerRows, firstOpenStep, papersList, type RowGroup } from '@/src/missing/model';
import { Body, Btn, Card, Gate, H1, H2, Notice, Page, Tick, ui } from '@/src/missing/ui';
import { useMissing } from '@/src/missing/useMissing';

const GROUPS: [RowGroup, string][] = [
  ['who', 'Missing person'], ['when', 'When'], ['where', 'Where'], ['looks', 'Looks'], ['clothes', 'Clothes and things'],
  ['health', 'Health'], ['phone', 'Phone and clues'],
];

export default function MissingCheckScreen() {
  const router = useRouter();
  const { answers, support, say, voiceLang, token, loading, patch, saveError } = useMissing();
  const [tried, setTried] = useState(false);
  // Several answers can share one line, so each word is changed before they are joined.
  const word = (line: string) => translate(say(line), voiceLang);
  const rows = answerRows(answers, word);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/missing/station'));
  const open = firstOpenStep(answers, !!support?.location);
  const agreed = answers.declaration === 'confirmed';

  const block = (id: string, title: string, list: { label: string; value: string }[], href: string, empty = 'Nothing added') => (
    <Card key={id} testID={`missing-check-${id}`}>
      <View style={ui.between}>
        <View style={ui.flex}><H2>{say(title)}</H2></View>
        <Pressable testID={`missing-change-${id}`} accessibilityRole="button" accessibilityLabel={`${say(list.length ? 'Change' : 'Add')}: ${say(title)}`} style={ui.change} onPress={() => router.push(href as never)}>
          <Text style={ui.changeText}>{say(list.length ? 'Change' : 'Add')}</Text>
        </Pressable>
      </View>
      {list.length ? <View>{list.map((r) => (
        <View key={r.label} style={ui.answer}><Text style={ui.answerLabel}>{r.label}</Text><Text style={ui.answerValue}>{r.value}</Text></View>
      ))}</View> : <Body>{say(empty)}</Body>}
    </Card>
  );
  const you = [['Your name', answers.reporter_name], ['Your mobile number', answers.reporter_mobile], ['Your address', answers.reporter_address]]
    .filter((r) => r[1]).map(([label, value]) => ({ label: say(label!), value: value! }));

  return (
    <Page testID="missing-check-screen" title={say('Your complaint draft')} onBack={back} backTestID="missing-check-back"
      alert={tried && !agreed && <Notice testID="missing-declaration-needed">{say('Please tick "This is true" at the end of this page first.')}</Notice>}
      footer={!!token && !loading && <Btn testID="missing-make" label={say('Make my draft')} grow
        onPress={() => (open ? router.push(`/missing/interview?step=${open}&from=check`) : agreed ? router.push('/missing/result') : setTried(true))} />}>
      <Gate loading={loading} signedIn={!!token} say={say}>
        <View><H1>{say('Check your answers')}</H1><Body>{say('Tap Change to correct anything.')}</Body></View>
        {saveError && <Notice>{say('Your last answer could not be saved on this device. Please try again.')}</Notice>}
        {GROUPS.map(([id, title]) => {
          const list = rows.filter((r) => r.group === id).map((r) => ({ label: say(r.label), value: r.value }));
          if (id === 'where' && support?.location) list.push({ label: say('Map point of the place'), value: say('Added') });
          return block(id, title, list, `/missing/interview?step=${id}&from=check`);
        })}
        {block('photos', 'Photos and papers', [
          ...(support?.photosAttached ? [{ label: say('Photographs'), value: say('Added') }] : []),
          ...(papersList(answers).length ? [{ label: say('Papers to carry'), value: papersList(answers).map(word).join('\n') }] : []),
        ], '/missing/attachments?from=check')}
        {block('station', 'Police station', answers.police_station ? [{ label: say('Police station'), value: answers.police_station }] : [], '/missing/station?from=check', 'You can write it on the letter by hand')}
        {block('you', 'Your details', you, '/missing/station?from=check', 'You can write it on the letter by hand')}
        <Card>
          <Tick testID="missing-declaration" on={agreed} onPress={() => patch({ declaration: agreed ? '' : 'confirmed' })}
            label={say('This is true as far as I know. I understand that giving false information to the police is an offence.')} />
        </Card>
      </Gate>
    </Page>
  );
}
