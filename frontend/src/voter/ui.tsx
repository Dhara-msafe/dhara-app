/** Pieces shared by the Voter help screens. */
import { type ReactNode, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../theme';
import { focusRingStyle } from '../a11yFocus';
import { SafeAreaView } from '../ui/SafeAreaView';
import { INDIAN_STATES } from '../indianStates';
import { useSay } from './words';

const c = theme.colors;

export function Card({ title, children, testID }: { title?: string; children: ReactNode; testID?: string }) {
  return (
    <View style={v.card} testID={testID}>
      {!!title && <Text style={v.cardTitle} accessibilityRole="header">{title}</Text>}
      {children}
    </View>
  );
}

export function MainButton({ label, onPress, disabled, testID }: { label: string; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={(st) => [v.main, (st.pressed || disabled) && v.pressed, focusRingStyle(st)]}
    >
      <Text style={v.mainText}>{label}</Text>
    </Pressable>
  );
}

/** Whose form it is, and that nothing is sent. Shown wherever a form is offered. */
export function OwnFormNote({ testID }: { testID?: string }) {
  const say = useSay();
  return (
    <View style={v.note} testID={testID}>
      <Ionicons name="information-circle-outline" size={18} color={c.navy} />
      <Text style={[v.body, v.flex]}>
        {say('DHARA is not the Election Commission. We only help you fill a draft of the official form. You check it, sign it and hand it in yourself. Until then nothing is filed.')}
      </Text>
    </View>
  );
}

export function List({ items, numbered }: { items: string[]; numbered?: boolean }) {
  return (
    <View style={v.list}>
      {items.map((item, i) => (
        <View key={item} style={v.listRow}>
          <Text style={v.bullet}>{numbered ? `${i + 1}.` : '•'}</Text>
          <Text style={[v.body, v.flex]}>{item}</Text>
        </View>
      ))}
    </View>
  );
}

/** Pick a state. `value` and the answer are the English name, as on the form. */
export function StatePicker({ value, label, onPick, testID }: { value?: string; label: string; onPick: (name: string, code: string) => void; testID?: string }) {
  const say = useSay();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value || say('Choose')}`}
        onPress={() => setOpen(true)}
        style={(st) => [v.input, v.picker, focusRingStyle(st)]}
      >
        <Text style={[v.inputText, v.flex, !value && { color: c.muted }]}>{value || say('Choose')}</Text>
        <Ionicons name="chevron-down" size={18} color={c.navy} />
      </Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={v.overlay}>
          <SafeAreaView style={v.sheet} edges={['bottom']}>
            <Text style={v.sheetTitle} accessibilityRole="header">{label}</Text>
            <FlatList
              data={INDIAN_STATES}
              keyExtractor={(i) => i.code}
              renderItem={({ item }) => (
                <Pressable
                  testID={`voter-state-${item.code}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: item.name === value }}
                  onPress={() => { setOpen(false); onPick(item.name, item.code); }}
                  style={(st) => [v.stateRow, focusRingStyle(st)]}
                >
                  <Text style={[v.inputText, v.flex]}>{item.name}</Text>
                  {item.name === value && <Ionicons name="checkmark" size={18} color={c.navy} />}
                </Pressable>
              )}
            />
            <Pressable testID="voter-state-close" accessibilityRole="button" onPress={() => setOpen(false)} style={(st) => [v.stateRow, focusRingStyle(st)]}>
              <Text style={v.textBtn}>{say('Close')}</Text>
            </Pressable>
          </SafeAreaView>
        </View>
      </Modal>
    </>
  );
}

export const v = StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.background },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.6 },
  scroll: { padding: theme.spacing.lg, gap: theme.spacing.md, paddingBottom: theme.spacing.xxxl, width: '100%', maxWidth: 760, alignSelf: 'center' },
  h2: { fontFamily: 'InterExtraBold', fontSize: 18, lineHeight: 24, color: c.ink, marginTop: 4 },
  body: { fontFamily: 'Inter', fontSize: 14, lineHeight: 20, color: c.ink },
  small: { fontFamily: 'Inter', fontSize: 12, lineHeight: 17, color: c.onSurfaceSecondary },
  card: { backgroundColor: c.surface, borderRadius: theme.radius.md, borderWidth: 1, borderColor: c.border, padding: theme.spacing.lg, gap: 10 },
  cardTitle: { fontFamily: 'InterExtraBold', fontSize: 16, lineHeight: 22, color: c.ink },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 14, borderRadius: theme.radius.md, backgroundColor: c.goldSoft, borderWidth: 1, borderColor: c.gold },
  main: { minHeight: 50, borderRadius: theme.radius.md, backgroundColor: c.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 10 },
  mainText: { color: '#FFFFFF', fontFamily: 'InterExtraBold', fontSize: 15, lineHeight: 21, textAlign: 'center' },
  list: { gap: 8 },
  listRow: { flexDirection: 'row', gap: 8 },
  bullet: { fontFamily: 'InterBold', fontSize: 14, lineHeight: 20, color: c.navy, minWidth: 14 },
  label: { fontFamily: 'InterBold', fontSize: 14, lineHeight: 20, color: c.ink },
  input: { minHeight: 48, borderRadius: theme.radius.md, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surface, paddingHorizontal: 14, paddingVertical: 10 },
  inputText: { fontFamily: 'Inter', fontSize: 16, color: c.ink },
  picker: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  error: { fontFamily: 'InterBold', fontSize: 13, lineHeight: 18, color: c.error },
  textBtn: { fontFamily: 'InterBold', fontSize: 14, color: c.navy, textDecorationLine: 'underline' },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(4,23,40,0.45)' },
  sheet: { backgroundColor: c.surface, borderTopLeftRadius: 18, borderTopRightRadius: 18, maxHeight: '80%', width: '100%', maxWidth: 760, alignSelf: 'center' },
  sheetTitle: { fontFamily: 'InterExtraBold', fontSize: 17, color: c.ink, padding: theme.spacing.lg },
  stateRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: theme.spacing.lg, borderTopWidth: 1, borderTopColor: c.border },
});
