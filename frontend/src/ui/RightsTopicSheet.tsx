/**
 * The information pop-up for one Rights card: the main points, then
 * "Ask Dhara for more", which opens Ask with this topic's question sent.
 * The points come from the server copy saved on the phone, so it opens
 * without internet.
 */
import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { focusRingStyle } from '@/src/a11yFocus';
import { tr } from '@/src/ui18n';
import { shownPoints } from '@/src/rightsTopics';

export type SheetTopic = {
  id: string; title: string; summary: string; points: string[];
  localized?: boolean; fallback_notice?: string | null;
};

type Props = {
  topic: SheetTopic | null;
  lang: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  onClose: () => void;
  onAskMore: (topicId: string) => void;
};

export function RightsTopicSheet({ topic, lang, icon, color, onClose, onAskMore }: Props) {
  return (
    <Modal visible={!!topic} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={tr('rights.close', lang)} testID="rights-sheet-backdrop" />
        {topic && (
          <View style={styles.sheet} testID="rights-sheet" accessibilityViewIsModal>
            <View style={styles.head}>
              <View style={[styles.icon, { backgroundColor: color }]}>
                <Ionicons name={icon} size={22} color="#FFFFFF" />
              </View>
              <Text style={styles.title} accessibilityRole="header">{topic.title}</Text>
              <Pressable
                testID="rights-sheet-close"
                onPress={onClose}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={tr('rights.close', lang)}
                style={(st) => [styles.close, focusRingStyle(st)]}
              >
                <Ionicons name="close" size={22} color={theme.colors.ink} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.body}>
              <Text style={styles.summary}>{topic.summary}</Text>
              {topic.localized === false && !!topic.fallback_notice && (
                <Text style={styles.notice} testID="rights-sheet-notice">{topic.fallback_notice}</Text>
              )}
              {shownPoints(topic).map((point, i) => (
                <View key={i} style={styles.row}>
                  <View style={[styles.dot, { backgroundColor: color }]} />
                  <Text style={styles.point}>{point}</Text>
                </View>
              ))}
              <Pressable
                testID="rights-sheet-ask"
                onPress={() => onAskMore(topic.id)}
                accessibilityRole="button"
                style={(st) => [styles.ask, st.pressed && styles.pressed, focusRingStyle(st)]}
              >
                <Ionicons name="chatbubble-ellipses-outline" size={18} color={theme.colors.onBrandPrimary} />
                <Text style={styles.askText}>{tr('rights.askMore', lang)}</Text>
              </Pressable>
            </ScrollView>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(6,26,48,0.45)' },
  sheet: { maxHeight: '82%', backgroundColor: theme.colors.surface, borderTopLeftRadius: 18, borderTopRightRadius: 18 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderBottomWidth: 1, borderBottomColor: theme.colors.border },
  icon: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, fontFamily: theme.fonts.bodyBold, fontSize: 17, lineHeight: 23, color: theme.colors.ink },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  body: { padding: 16, paddingBottom: 28 },
  summary: { fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 21, color: theme.colors.muted, marginBottom: 12 },
  notice: { fontFamily: theme.fonts.body, fontSize: 13, lineHeight: 19, color: theme.colors.goldText, backgroundColor: theme.colors.goldMuted, borderRadius: 10, padding: 10, marginBottom: 12 },
  row: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 8 },
  point: { flex: 1, fontFamily: theme.fonts.body, fontSize: 15, lineHeight: 23, color: theme.colors.ink },
  ask: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 50, marginTop: 8, borderRadius: theme.radius.md, backgroundColor: theme.colors.brand },
  pressed: { opacity: 0.85 },
  askText: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: theme.colors.onBrandPrimary },
});
