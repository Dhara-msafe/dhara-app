/** One page of Campus safety. Helplines, The law and the state list are built
 *  from the chosen state; the rest read the same everywhere. */
import { ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { PageTitleRow } from '@/src/ui/PageTitleRow';
import { useAuth } from '@/src/auth';
import { INDIAN_STATES } from '@/src/indianStates';
import { openStaticPage } from '@/src/outbound';
import { checkedOn, pickCollegeState, useCollegeState } from '@/src/campus/collegeState';
import { NATIONAL_NUMBERS, PAGES } from '@/src/campus/pages';
import { BlockView, Bullets, GoButton, List, NoLawNotice, Row, StateBar, s } from '@/src/campus/ui';

const longDay = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
};
type Chosen = ReturnType<typeof useCollegeState>;

function Helplines({ code, name, info }: Chosen) {
  const numbers = NATIONAL_NUMBERS.filter((n) => !code || !n.notIn?.includes(code));
  return (
    <>
      <StateBar name={name} />
      <Text style={s.h2} accessibilityRole="header">All of India</Text>
      <List>
        {numbers.map((n, i) => (
          <Row key={n.number} title={n.label} detail={n.about ? `${n.number} · ${n.about}` : n.number} call={n.number} first={i === 0} testID={`campus-dial-${n.number}`} />
        ))}
      </List>
      {!!info && (
        <>
          <Text style={s.h2} accessibilityRole="header">{name}</Text>
          <List>
            {info.commission ? (
              <Row title="State Women's Commission" detail={`${info.commission.number} · ${info.commission.kind}`} call={info.commission.number} first testID="campus-dial-commission" />
            ) : (
              <Row title="State Women's Commission" detail="No office number on the national list. Call 14490." first />
            )}
            {info.helplines.map((h) => (
              <Row
                key={h.number} title={h.label} detail={`${h.number} · ${h.about}`} testID="campus-dial-state"
                {...(h.kind === 'whatsapp' ? { whatsapp: h.number } : { call: h.number })}
              />
            ))}
          </List>
        </>
      )}
      <Text style={s.small}>You press call yourself. Office numbers work only in office hours.</Text>
    </>
  );
}

function Law({ code, name, info }: Chosen) {
  const router = useRouter();
  const open = (page: string) => () => router.push(`/campus-safety/${page}` as never);
  const law = info?.law;
  return (
    <>
      <StateBar name={name} />
      {!!info && !law && <NoLawNotice name={name} />}
      {!!law && (
        <>
          <View style={s.box}>
            <Text style={s.small}>State law</Text>
            <Text style={s.title} testID="campus-law-name">{law.name}</Text>
          </View>
          <Text style={s.h2} accessibilityRole="header">Punishment</Text>
          <View style={s.box}><Bullets lines={law.punishment} /></View>
          <Text style={s.h2} accessibilityRole="header">What the college must do</Text>
          <View style={s.box}><Text style={s.body}>{law.college}</Text></View>
          {!!law.also && (
            <>
              <Text style={s.h2} accessibilityRole="header">Also</Text>
              <View style={s.box}><Text style={s.body}>{law.also}</Text></View>
            </>
          )}
          {!!law.note && <Text style={s.body} testID="campus-law-note">{law.note}</Text>}
          <GoButton label="Read the law" icon="open-outline" onPress={() => { void openStaticPage(law.source_url); }} testID="campus-law-source" />
          <Text style={s.body}>The national rules apply here too.</Text>
        </>
      )}
      <GoButton label="National rules" onPress={open('national')} testID="campus-go-national" />
      <GoButton label="When it is a crime" onPress={open('crime')} testID="campus-go-crime" />
      <Text style={s.small}>This is general information, not legal advice.</Text>
      {!!code && <Text style={s.small}>{`Checked on ${longDay(checkedOn(code))}.`}</Text>}
    </>
  );
}

function PickState({ code, onPick }: { code: string | null; onPick: (code: string) => void }) {
  return (
    <>
      <Text style={s.body}>Choose where the college is, even if your home is in another state. We show help for that state only.</Text>
      <List>
        {INDIAN_STATES.map((x, i) => (
          <Row key={x.code} title={x.name} detail={x.code === code ? 'Chosen' : undefined} first={i === 0} testID={`campus-state-${x.code}`} onPick={() => onPick(x.code)} />
        ))}
      </List>
    </>
  );
}

const STATE_PAGES: Record<string, string> = { help: 'Helplines', law: 'The law', state: 'Where is your college?' };

export default function CampusPage() {
  const router = useRouter();
  const { user } = useAuth();
  const key = String(useLocalSearchParams<{ page: string }>().page);
  const chosen = useCollegeState();
  const page = PAGES[key];
  const back = () => (router.canGoBack() ? router.back() : router.replace('/campus-safety'));

  return (
    <SafeAreaView style={s.safe} edges={[]} testID={`campus-page-${key}`}>
      <PageTitleRow title={page?.title ?? STATE_PAGES[key] ?? 'Campus safety'} onBack={back} backTestID="campus-page-back" />
      <ScrollView contentContainerStyle={s.scroll}>
        {key === 'help' ? <Helplines {...chosen} />
          : key === 'law' ? <Law {...chosen} />
            : key === 'state' ? <PickState code={chosen.code} onPick={(code) => { pickCollegeState(user?.id, code); back(); }} />
              : page ? page.blocks.map((b, i) => (
                <BlockView key={i} block={b} notice={!!chosen.info && !chosen.info.law && <NoLawNotice name={chosen.name} />} />
              ))
                : <GoButton label="Open Campus safety" onPress={() => router.replace('/campus-safety')} />}
      </ScrollView>
    </SafeAreaView>
  );
}
