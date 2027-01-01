/** Everything to know before DHARA may listen for the safety phrase. Shown before the phone's own microphone question. */
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { focusRingStyle } from '@/src/a11yFocus';
import { EmergencyWarning } from '@/src/components/EmergencyWarning';
import { phraseNotice } from './phraseNoticeText';

const c = theme.colors;

export function PhraseNotice({ visible, isGuest, onAgree, onDecline }: {
  visible: boolean; isGuest: boolean; onAgree: () => void; onDecline: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onDecline}>
      <View style={st.backdrop}>
        <View style={st.sheet} testID="phrase-notice" accessibilityViewIsModal>
          <ScrollView contentContainerStyle={st.body}>
            <Text style={st.title} accessibilityRole="header">Before DHARA listens for your phrase</Text>
            <EmergencyWarning />
            {phraseNotice(isGuest).map((p) => (
              <View key={p.title} style={st.row}>
                <Ionicons name={p.icon as any} size={20} color={c.navy} style={{ marginTop: 1 }} />
                <View style={{ flex: 1 }}>
                  <Text style={st.head}>{p.title}</Text>
                  <Text style={st.text}>{p.text}</Text>
                </View>
              </View>
            ))}
          </ScrollView>
          <View style={st.foot}>
            <Pressable testID="phrase-notice-agree" style={(s) => [st.agree, focusRingStyle(s)]} onPress={onAgree} accessibilityRole="button">
              <Text style={st.agreeText}>I agree, turn on listening</Text>
            </Pressable>
            <Pressable testID="phrase-notice-decline" style={(s) => [st.no, focusRingStyle(s)]} onPress={onDecline} accessibilityRole="button">
              <Text style={st.noText}>No, keep it off</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(16,24,40,0.5)', justifyContent: 'flex-end' },
  sheet: { maxHeight: '94%', width: '100%', maxWidth: 560, alignSelf: 'center', backgroundColor: c.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  body: { padding: 20, paddingBottom: 8, gap: 12 },
  title: { fontFamily: theme.fonts.displayBold, fontSize: 19, lineHeight: 25, color: c.navy },
  row: { flexDirection: 'row', gap: 12 },
  head: { fontFamily: theme.fonts.bodyBold, fontSize: 14.5, lineHeight: 20, color: c.ink },
  text: { fontFamily: theme.fonts.body, fontSize: 13.5, lineHeight: 19, color: c.disabledFg, marginTop: 2 },
  foot: { padding: 20, paddingTop: 10, paddingBottom: 28, gap: 8, borderTopWidth: 1, borderTopColor: c.lines },
  agree: { minHeight: 50, borderRadius: 12, backgroundColor: c.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  agreeText: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: '#fff' },
  no: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: c.borderStrong, alignItems: 'center', justifyContent: 'center' },
  noText: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: c.navy },
});
