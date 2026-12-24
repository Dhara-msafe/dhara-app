/** Missing Person: rights in plain words, and the numbers to call. */
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Body, CallBtn, Card, H2, Page, ui } from '@/src/missing/ui';
import { useMissing } from '@/src/missing/useMissing';

const RIGHTS: [string, string][] = [
  ['No 24-hour wait, for anyone', 'The Supreme Court says an FIR must be registered at once for every missing person, child or adult.'],
  ['Any police station', 'Any station must take your complaint and pass it to the right one. This is called a Zero FIR.'],
  ['Free copy of the FIR', 'The police must give you a copy without any charge. Keep it safely.'],
  ['If they refuse', 'You can write to the Superintendent of Police, and then go to the Magistrate.'],
  ['Missing child', 'You can also report on the government site Mission Vatsalya (Khoya-Paya).'],
];
const NUMBERS: [string, string][] = [
  ['112', 'Police and emergency'], ['1098', 'Childline, for a missing child'], ['181', 'Women helpline'],
  ['139', 'Railway help, if last seen on a train'], ['15100', 'Free legal help (NALSA)'],
];

export default function MissingRightsScreen() {
  const router = useRouter();
  const { say } = useMissing();
  return (
    <Page testID="missing-rights-screen" title={say('Your rights')} onBack={() => (router.canGoBack() ? router.back() : router.replace('/missing'))} backTestID="missing-rights-back">
      <View style={ui.wrapRow}>{NUMBERS.map(([n, label]) => <CallBtn key={n} number={n} label={say(label)} red={n === '112'} />)}</View>
      {RIGHTS.map(([title, body]) => <Card key={title}><H2>{say(title)}</H2><Body>{say(body)}</Body></Card>)}
    </Page>
  );
}
