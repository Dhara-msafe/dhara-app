/** One page of Children: a topic, "Are you under 18?" or the list of states. */
import { ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { PageTitleRow } from '@/src/ui/PageTitleRow';
import { useAuth } from '@/src/auth';
import { INDIAN_STATES } from '@/src/indianStates';
import { pickChildState, useChildState } from '@/src/children/childState';
import { CHILD_PAGES, forChild, forState } from '@/src/children/pages';
import { comingSoonFor } from '@/src/preview/comingSoon';
import { useUnder18 } from '@/src/under18';
import { BlockView, GoButton, List, Row, StateBar, s } from '@/src/campus/ui';

/** In two states newer child marriages are void. Everywhere else the person asks a court. */
function AlreadyMarried({ name, differs }: { name: string; differs?: string }) {
  return (
    <>
      <StateBar name={name} label="The child is in" to="/children/state" />
      <View style={s.box} testID="children-married">
        <Text style={s.title}>{differs ? 'The rule in this state' : 'The marriage can be cancelled'}</Text>
        <Text style={s.body}>
          {differs ?? 'The person who was a child can ask the District Court to cancel it. If they are still under 18, a guardian can ask for them, together with the Child Marriage Prohibition Officer. A girl can ask until she is 20. A boy should ask free legal aid soon, because there is a time limit.'}
        </Text>
        {!name && <Text style={s.body}>Karnataka and Haryana have a different rule. Choose the state to see it.</Text>}
      </View>
    </>
  );
}

export default function ChildrenPage() {
  const router = useRouter();
  const { user } = useAuth();
  const params = useLocalSearchParams<{ page: string; me?: string }>();
  const key = String(params.page);
  const { code, name, info } = useChildState();
  const page = CHILD_PAGES[key];
  // Help and rights only, no drafting links, for anyone who said they are under 18.
  const said = useUnder18();
  const child = !!params.me || said;
  const back = () => (router.canGoBack() ? router.back() : router.replace('/children'));

  if (comingSoonFor('/children')) return null; // the Coming soon screen is shown instead
  return (
    <SafeAreaView style={s.safe} edges={[]} testID={`children-page-${key}`}>
      <PageTitleRow title={page?.title ?? (key === 'state' ? 'Where is the child?' : 'Children')} onBack={back} backTestID="children-page-back" />
      <ScrollView contentContainerStyle={s.scroll}>
        {key === 'state' ? (
          <List>
            {INDIAN_STATES.map((x, i) => (
              <Row
                key={x.code} title={x.name} detail={x.code === code ? 'Chosen' : undefined} first={i === 0} testID={`children-state-${x.code}`}
                onPick={() => { pickChildState(user?.id, x.code); back(); }}
              />
            ))}
          </List>
        ) : page ? (
          <>
            {(child ? forChild(page.blocks) : page.blocks).map((b, i) => (
              <BlockView key={i} block={forState(b, code)} notice={<AlreadyMarried name={name} differs={info.marriage} />} />
            ))}
            {key !== 'under-18' && <Text style={s.small}>This is general information, not legal advice.</Text>}
          </>
        ) : <GoButton label="Open Children" onPress={() => router.replace('/children')} />}
      </ScrollView>
    </SafeAreaView>
  );
}
