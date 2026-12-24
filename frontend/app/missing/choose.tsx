/** Missing Person: the basics are in. Make the complaint now, or add more first. */
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { Body, Btn, Card, Gate, H1, H2, Page } from '@/src/missing/ui';
import { useMissing } from '@/src/missing/useMissing';

export default function MissingChooseScreen() {
  const router = useRouter();
  const { say, token, loading } = useMissing();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/missing'));
  return (
    <Page testID="missing-choose-screen" title={say('Missing person')} onBack={back} backTestID="missing-choose-back">
      <Gate loading={loading} signedIn={!!token} say={say}>
        <View><Ionicons name="checkmark-circle" size={40} color={theme.colors.success} /></View>
        <H1>{say('You have told us enough to make a complaint')}</H1>
        <Card>
          <H2>{say('Go to the police now')}</H2>
          <Body>{say('Best if you are in a hurry. You can add more later.')}</Body>
          <Btn testID="missing-choose-complaint" icon="document-text-outline" label={say('Make my complaint now')} onPress={() => router.push('/missing/station')} />
        </Card>
        <Card>
          <H2>{say('Add more about {name}')}</H2>
          <Body>{say('Looks, clothes, health, phone and photos. Skip what you do not know. It helps the police search faster.')}</Body>
          <Btn testID="missing-choose-details" kind="light" icon="add" label={say('Add more details')} onPress={() => router.push('/missing/interview?step=looks')} />
        </Card>
      </Gate>
    </Page>
  );
}
