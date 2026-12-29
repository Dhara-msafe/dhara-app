/**
 * Missing Person: opening page. Calls first, then the complaint.
 *
 * DATA POLICY: answers and the map point stay on the device. The letter is
 * made on the device. Photos are stored privately only when the person agrees.
 * Route: /missing
 */
import { AccountCopyCard } from '@/src/restore/AccountCopyCard';
import { useAccountCopy } from '@/src/restore/useAccountCopy';
import { useEffect } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { trackEvent } from '@/src/analytics';
import { PageTitleRow } from '@/src/ui/PageTitleRow';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { reportProgress } from '@/src/missing/model';
import { Body, Btn, CallBtn, Card, H2, LinkRow, Notice, Warn, ui } from '@/src/missing/ui';
import { useMissing } from '@/src/missing/useMissing';

const NAVY = theme.colors.primary;
const RED = theme.colors.error;
const BG = theme.colors.background;

export default function MissingEntryScreen() {
  const copy = useAccountCopy();
  const router = useRouter();
  const { answers, support, say, loading, saveError } = useMissing();
  useEffect(() => { trackEvent('missing_person_flow_started'); }, []);

  const saved = !loading && !!answers.missing_name;
  const { status, route: next } = reportProgress(answers, !!support?.location, !!support?.followUp?.firNumber);

  return (
    <SafeAreaView testID="missing-entry-screen" style={s.safe} edges={['bottom']}>
      <PageTitleRow title={say('Missing person')} onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} backTestID="missing-entry-back" testID="missing-title-row" />
      <ScrollView contentContainerStyle={s.scroll}>
        <View style={s.column}>
          <Warn>
            <Text style={s.urgent}>{say('If there is danger, call the police now. Do not wait.')}</Text>
          </Warn>
          <View style={ui.wrapRow}>
            <CallBtn number="112" label={say('Police and emergency')} red />
            <CallBtn number="1098" label={say('Childline, for a missing child')} />
          </View>
          <Card>
            <View style={s.right}>
              <Ionicons name="shield-checkmark" size={24} color={NAVY} />
              <View style={ui.flex}>
                <H2>{say('You do not have to wait 24 hours')}</H2>
                <Body>{say('Police must register an FIR at once for any missing person, child or adult.')}</Body>
              </View>
            </View>
          </Card>
          {saveError && <Notice>{say('Your saved answers could not be read. Please go back and open this page again.')}</Notice>}
          {saved && (
            <Card testID="missing-saved-card">
              <H2>{answers.missing_name}</H2>
              <Body>{say(status)}</Body>
              <Btn testID="missing-continue" label={say('Continue')} onPress={() => router.push(next as never)} />
            </Card>
          )}
          {!saved && !loading && (
            <Card>
              <H2>{say('Write a police complaint draft')}</H2>
              <Body>{say('3 short steps: who, when and where. Speak or type. Your answers save as you go.')}</Body>
              <Btn testID="missing-start-interview" label={say('Start')} onPress={() => router.push('/missing/interview?step=who')} />
            </Card>
          )}
          <LinkRow testID="missing-open-rights" icon="call-outline" title={say('Your rights and who to call')} onPress={() => router.push('/missing/rights')} />
          <AccountCopyCard />
          <Text style={ui.small}>{copy.on ? 'Your answers are saved on this phone, with a locked copy in your account. Only when you speak or search the map, that recording or place goes to our server to get the words or the map. The app does not send anything to the police.' : say('Your answers are saved on this device. Only when you speak or search the map, that recording or place goes to our server to get the words or the map. The app does not send anything to the police.')}</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: BG },
  scroll: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 40 },
  column: { width: '100%', maxWidth: 640, alignSelf: 'center', gap: 14 },
  urgent: { color: RED, fontFamily: 'InterSemiBold', fontSize: 15, lineHeight: 21 },
  right: { flexDirection: 'row', gap: 12 },
});
