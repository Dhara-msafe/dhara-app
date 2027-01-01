/**
 * Children: help when a child is hurt, missing or in danger. Opens without
 * sign-in. The words are in src/children/pages.ts, the state facts in
 * src/children/states.json.
 */
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { PageTitleRow } from '@/src/ui/PageTitleRow';
import { theme } from '@/src/theme';
import { focusRingStyle } from '@/src/a11yFocus';
import { comingSoonFor } from '@/src/preview/comingSoon';
import { useChildState } from '@/src/children/childState';
import { FIRST_CALL, FREE_LEGAL, STATE_HELP } from '@/src/children/pages';
import { Emergency, List, Row, StateBar, s } from '@/src/campus/ui';

const HAPPENED: { page: string; title: string; sub: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { page: 'sexual-abuse', title: 'Sexual abuse', sub: 'Touching, pictures or messages', icon: 'hand-left-outline' },
  { page: 'hurt', title: 'Beaten or neglected', sub: 'At home or in care', icon: 'home-outline' },
  { page: 'missing', title: 'Child is missing', sub: 'Do not wait', icon: 'search-outline' },
  { page: 'found', title: 'Found a child', sub: 'Lost, alone or begging', icon: 'location-outline' },
  { page: 'online', title: 'Online abuse', sub: 'Threats, pictures, blackmail', icon: 'phone-portrait-outline' },
  { page: 'work', title: 'Made to work', sub: 'Under 14, or dangerous work', icon: 'briefcase-outline' },
  { page: 'marriage', title: 'Child marriage', sub: 'Planned or already done', icon: 'calendar-outline' },
  { page: 'school', title: 'Hurt at school', sub: 'Hit or shamed by staff', icon: 'school-outline' },
];

export default function Children() {
  const router = useRouter();
  const { name, info } = useChildState();
  if (comingSoonFor('/children')) return null; // the Coming soon screen is shown instead
  return (
    <SafeAreaView style={s.safe} edges={[]} testID="children-screen">
      <PageTitleRow title="Children" onBack={() => (router.canGoBack() ? router.back() : router.replace('/all-help'))} backTestID="children-back" />
      <ScrollView contentContainerStyle={s.scroll}>
        <Emergency label="Child in danger now? Call 112" />
        <List><Row {...FIRST_CALL} first testID="children-1098" /></List>

        <Text style={s.h2} accessibilityRole="header">What happened?</Text>
        <View style={s.tiles}>
          {HAPPENED.map((x) => (
            <Pressable
              key={x.page} testID={`children-tile-${x.page}`} accessibilityRole="button"
              onPress={() => router.push(`/children/${x.page}` as never)}
              style={(st) => [s.tile, st.pressed && s.pressed, focusRingStyle(st)]}
            >
              <Ionicons name={x.icon} size={26} color={theme.colors.navy} />
              <Text style={s.title}>{x.title}</Text>
              <Text style={s.small}>{x.sub}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={s.h2} accessibilityRole="header">In your state</Text>
        <StateBar name={name} label="The child is in" to="/children/state" />
        <List>
          {!!info.commission && (
            <Row title={`State child rights commission ${info.commission.number}`} detail="Office number, for complaints" icon="call-outline" call={info.commission.number} first testID="children-commission" />
          )}
          {!!info.form_url && (
            <Row title={`Complaint form for ${name}`} detail="National child rights commission" icon="document-text-outline" url={info.form_url} first testID="children-form" />
          )}
          <Row {...STATE_HELP.district} first={!info.commission && !info.form_url} testID="children-district" />
          <Row {...STATE_HELP.national} testID="children-national" />
          <Row title={`Call the national commission`} detail={`${STATE_HELP.nationalPhone}. Office number.`} icon="call-outline" call={STATE_HELP.nationalPhone} testID="children-national-phone" />
        </List>

        <Text style={s.h2} accessibilityRole="header">More help</Text>
        <List>
          <Row title="Are you under 18?" detail="A page written for you" icon="happy-outline" to="/children/under-18" first testID="children-under-18" />
          <Row {...FREE_LEGAL} testID="children-15100" />
        </List>
        <Text style={s.small}>This is general information, not legal advice.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}
