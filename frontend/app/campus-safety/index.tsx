/**
 * Campus safety: ragging and harassment at college. The words of the inner
 * pages are in src/campus/pages.ts, the state facts in src/campus/states.json.
 */
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { PageTitleRow } from '@/src/ui/PageTitleRow';
import { theme } from '@/src/theme';
import { focusRingStyle } from '@/src/a11yFocus';
import { useCollegeState } from '@/src/campus/collegeState';
import { Emergency, NoLawNotice, StateBar, s } from '@/src/campus/ui';

type Tile = { page: string; title: string; sub: string; icon: keyof typeof Ionicons.glyphMap };
const HAPPENED: Tile[] = [
  { page: 'ragging', title: 'Ragging', sub: 'Teased, forced, threatened or hurt', icon: 'people-outline' },
  { page: 'harassment', title: 'Sexual harassment', sub: 'By a student, teacher or staff', icon: 'shield-outline' },
];
const DO: Tile[] = [
  { page: 'help', title: 'Helplines', sub: 'National and state numbers', icon: 'call-outline' },
  { page: 'law', title: 'The law', sub: 'What applies in your state', icon: 'book-outline' },
  { page: 'letter', title: 'Write to your college', sub: 'Make a draft letter', icon: 'document-text-outline' },
  { page: 'proof', title: 'Keep proof', sub: 'What to save', icon: 'camera-outline' },
  { page: 'stuck', title: 'College not acting?', sub: 'Who to go to next', icon: 'alert-circle-outline' },
  { page: 'police', title: 'Go to the police', sub: 'Make a draft complaint', icon: 'ribbon-outline' },
];

export default function CampusSafety() {
  const router = useRouter();
  const { name, info } = useCollegeState();
  const tiles = (list: Tile[]) => (
    <View style={s.tiles}>
      {list.map((x) => (
        <Pressable
          key={x.page} testID={`campus-tile-${x.page}`} accessibilityRole="button"
          onPress={() => router.push(`/campus-safety/${x.page}` as never)}
          style={(st) => [s.tile, st.pressed && s.pressed, focusRingStyle(st)]}
        >
          <Ionicons name={x.icon} size={26} color={theme.colors.navy} />
          <Text style={s.title}>{x.title}</Text>
          <Text style={s.small}>{x.sub}</Text>
        </Pressable>
      ))}
    </View>
  );
  return (
    <SafeAreaView style={s.safe} edges={[]} testID="campus-safety-screen">
      <PageTitleRow title="Campus safety" onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/home'))} backTestID="campus-back" />
      <ScrollView contentContainerStyle={s.scroll}>
        <StateBar name={name} />
        {!!info && !info.law && <NoLawNotice name={name} />}
        <Emergency />
        <Text style={s.h2} accessibilityRole="header">What happened?</Text>
        {tiles(HAPPENED)}
        <Text style={s.h2} accessibilityRole="header">What you can do</Text>
        {tiles(DO)}
        <Text style={s.small}>This is general information, not legal advice. For free legal help, call 15100.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}
