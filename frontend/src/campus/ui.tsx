/** Pieces of the Campus safety pages. */
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { theme } from '../theme';
import { focusRingStyle } from '../a11yFocus';
import { openStaticPage, shouldDispatch } from '../outbound';
import { openPhone } from '../women/helpActions';
import type { Block, Item } from './pages';

const c = theme.colors;
const CAN_CALL = shouldDispatch('dialler');
type Icon = keyof typeof Ionicons.glyphMap;

/** One line of a list: opens a page, opens the dialler, or is only text. */
export function Row({ title, detail, to, call, url, whatsapp, number, icon, first, testID, onPick }: Omit<Item, 'detail' | 'icon' | 'notIn'> & {
  detail?: string; whatsapp?: string; number?: number; icon?: Icon; first?: boolean; testID?: string; onPick?: () => void;
}) {
  const router = useRouter();
  const [status, setStatus] = useState('');
  const dials = !!call && CAN_CALL;
  const onPress = onPick ? onPick : to ? () => router.push(to as never)
    : dials ? async () => setStatus(await openPhone(call!))
      : url ? () => { void openStaticPage(url); }
      : whatsapp ? () => { void openStaticPage(`https://wa.me/91${whatsapp}`); }
        : undefined;
  const body = (
    <>
      {number ? <View style={s.num}><Text style={s.numText}>{number}</Text></View>
        : icon ? <Ionicons name={icon} size={22} color={c.navy} /> : null}
      <View style={s.flex}>
        <Text style={s.title}>{title}</Text>
        {!!detail && <Text style={s.detail} selectable={!onPress}>{detail}</Text>}
      </View>
      {dials || whatsapp ? <View style={s.call}><Ionicons name={dials ? 'call' : 'logo-whatsapp'} size={18} color="#FFFFFF" /></View>
        : url ? <Ionicons name="open-outline" size={20} color={c.navy} />
        : to ? <Ionicons name="chevron-forward" size={20} color={c.navy} /> : null}
    </>
  );
  return (
    <View style={!first && s.line}>
      {onPress ? (
        <Pressable testID={testID} accessibilityRole="button" onPress={onPress} style={(st) => [s.row, st.pressed && s.pressed, focusRingStyle(st)]}>{body}</Pressable>
      ) : <View testID={testID} style={s.row}>{body}</View>}
      {!!status && <Text style={s.status} accessibilityLiveRegion="polite" selectable>{status}</Text>}
    </View>
  );
}

export const List = ({ children }: { children: React.ReactNode }) => <View style={s.list}>{children}</View>;

export function Emergency({ label = 'In danger now? Call 112' }: { label?: string }) {
  const [status, setStatus] = useState('');
  return (
    <>
      <Pressable
        testID="campus-112" accessibilityRole="button" accessibilityLabel={label}
        onPress={async () => setStatus(await openPhone('112'))}
        style={(st) => [s.red, st.pressed && s.pressed, focusRingStyle(st)]}
      >
        <Text style={s.redText}>{label}</Text>
        <Ionicons name="call" size={20} color="#FFFFFF" />
      </Pressable>
      {!!status && <Text style={s.detail} accessibilityLiveRegion="polite" selectable>{status}</Text>}
    </>
  );
}

export function GoButton({ label, onPress, main, icon = 'chevron-forward', testID }: {
  label: string; onPress: () => void; main?: boolean; icon?: Icon; testID?: string;
}) {
  return (
    <Pressable testID={testID} accessibilityRole="button" onPress={onPress} style={(st) => [s.go, main && s.goMain, st.pressed && s.pressed, focusRingStyle(st)]}>
      <Text style={[s.goText, main && s.goTextMain]}>{label}</Text>
      <Ionicons name={icon} size={18} color={main ? '#FFFFFF' : c.navy} />
    </Pressable>
  );
}

/** "My college is in: Telangana. Change" */
export function StateBar({ name, label = 'My college is in', to = '/campus-safety/state' }: { name: string; label?: string; to?: string }) {
  const router = useRouter();
  return (
    <Pressable
      testID="campus-state" accessibilityRole="button" onPress={() => router.push(to as never)}
      style={(st) => [s.state, st.pressed && s.pressed, focusRingStyle(st)]}
    >
      <Ionicons name="location-outline" size={22} color={c.navy} />
      <View style={s.flex}>
        <Text style={s.detail}>{label}</Text>
        <Text style={s.title}>{name || 'Choose the state'}</Text>
      </View>
      <Text style={s.change}>{name ? 'Change' : 'Choose'}</Text>
    </Pressable>
  );
}

/** Shown on top wherever the chosen state has no ragging law of its own. */
export function NoLawNotice({ name }: { name: string }) {
  const router = useRouter();
  return (
    <View style={s.notice} testID="campus-no-law">
      <View style={s.noticeHead}>
        <Ionicons name="information-circle-outline" size={22} color={c.navy} />
        <Text style={[s.title, s.flex]}>No separate ragging law found for this state</Text>
      </View>
      <Text style={s.detail}>{name}</Text>
      <Text style={s.body}>You are still protected. The national UGC rules cover colleges in every state, and the criminal law applies everywhere.</Text>
      <Pressable testID="campus-what-applies" accessibilityRole="button" onPress={() => router.push('/campus-safety/national')} style={(st) => [s.noticeLink, focusRingStyle(st)]}>
        <Text style={s.change}>See what applies</Text>
      </Pressable>
    </View>
  );
}

export function Bullets({ lines }: { lines: string[] }) {
  return (
    <>
      {lines.map((line) => (
        <View key={line} style={s.bullet}>
          <View style={s.dot} />
          <Text style={[s.body, s.flex]}>{line}</Text>
        </View>
      ))}
    </>
  );
}

export function BlockView({ block, notice }: { block: Block; notice: React.ReactNode }) {
  const router = useRouter();
  switch (block.t) {
    case 'p': return <Text style={s.body}>{block.text}</Text>;
    case 'h': return <Text style={s.h2} accessibilityRole="header">{block.text}</Text>;
    case 'src': return <Text style={s.small}>{block.text}</Text>;
    case 'notice': return <>{notice}</>;
    case 'emergency': return <Emergency label={block.label} />;
    case 'box': return (
      <View style={s.box}>
        {!!block.title && <Text style={s.title}>{block.title}</Text>}
        {!!block.list && <Bullets lines={block.list} />}
        {!!block.text && <Text style={s.body}>{block.text}</Text>}
      </View>
    );
    case 'steps':
    case 'facts': return (
      <List>
        {block.items.map((item, i) => (
          <Row key={item.title} {...item} number={block.t === 'steps' ? i + 1 : undefined} first={i === 0} testID={`campus-row-${i + 1}`} />
        ))}
      </List>
    );
    case 'times': return (
      <View style={s.times}>
        {block.items.map((x) => (
          <View key={x.big} style={s.time}><Text style={s.timeBig}>{x.big}</Text><Text style={s.timeSmall}>{x.small}</Text></View>
        ))}
      </View>
    );
    case 'go': return <GoButton label={block.label} main={block.main} onPress={() => router.push(block.to as never)} testID={`campus-go-${block.to.split('/').pop()}`} />;
    case 'link': return <GoButton label={block.label} icon="open-outline" onPress={() => { void openStaticPage(block.url); }} testID="campus-link" />;
  }
}

export const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.background },
  scroll: { padding: theme.spacing.lg, gap: theme.spacing.md, paddingBottom: theme.spacing.xxxl, width: '100%', maxWidth: 760, alignSelf: 'center' },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.75 },
  h2: { fontFamily: 'InterExtraBold', fontSize: 18, lineHeight: 24, color: c.ink, marginTop: 8 },
  title: { fontFamily: 'InterBold', fontSize: 15, lineHeight: 21, color: c.ink },
  body: { fontFamily: 'Inter', fontSize: 14, lineHeight: 20, color: c.ink },
  detail: { fontFamily: 'Inter', fontSize: 13, lineHeight: 18, color: c.onSurfaceSecondary },
  small: { fontFamily: 'Inter', fontSize: 12, lineHeight: 17, color: c.onSurfaceSecondary },
  list: { backgroundColor: c.surface, borderRadius: theme.radius.md, borderWidth: 1, borderColor: c.border, overflow: 'hidden' },
  line: { borderTopWidth: 1, borderTopColor: c.divider },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 14, paddingVertical: 10 },
  num: { width: 28, height: 28, borderRadius: 14, backgroundColor: c.navySoft, alignItems: 'center', justifyContent: 'center' },
  numText: { fontFamily: 'InterBold', fontSize: 14, color: c.navy },
  call: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.navy, alignItems: 'center', justifyContent: 'center' },
  status: { fontFamily: 'Inter', fontSize: 13, lineHeight: 18, color: c.onSurfaceSecondary, paddingHorizontal: 14, paddingBottom: 10 },
  red: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 52,
    borderRadius: theme.radius.md, backgroundColor: c.emergencyRed, paddingHorizontal: 16, paddingVertical: 8,
  },
  redText: { flex: 1, minWidth: 0, color: '#FFFFFF', fontFamily: 'InterExtraBold', fontSize: 16, lineHeight: 22 },
  go: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 48,
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: theme.radius.md, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surface,
  },
  goMain: { backgroundColor: c.navy, borderColor: c.navy },
  goText: { flex: 1, minWidth: 0, color: c.navy, fontFamily: 'InterBold', fontSize: 14, lineHeight: 20 },
  goTextMain: { color: '#FFFFFF' },
  state: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingHorizontal: 14, paddingVertical: 8,
    borderRadius: theme.radius.md, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface,
  },
  change: { fontFamily: 'InterBold', fontSize: 14, color: c.navy, textDecorationLine: 'underline' },
  notice: { padding: 14, gap: 6, borderRadius: theme.radius.md, backgroundColor: c.goldSoft, borderWidth: 1, borderColor: c.gold },
  noticeHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  noticeLink: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  box: { backgroundColor: c.surface, borderRadius: theme.radius.md, borderWidth: 1, borderColor: c.border, padding: 14, gap: 8 },
  bullet: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.navy, marginTop: 7 },
  times: { flexDirection: 'row', gap: 8 },
  time: { flex: 1, minWidth: 0, backgroundColor: c.navySoft, borderRadius: theme.radius.md, padding: 10, gap: 2 },
  timeBig: { fontFamily: 'InterExtraBold', fontSize: 15, lineHeight: 21, color: c.navy },
  timeSmall: { fontFamily: 'Inter', fontSize: 12, lineHeight: 17, color: c.ink },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 9 },
  tile: { width: '48%', backgroundColor: c.tileBg, borderRadius: 13, borderWidth: 1, borderColor: c.tileBorder, paddingVertical: 14, paddingHorizontal: 12, gap: 4, minHeight: 100 },
});
