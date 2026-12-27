import { StyleSheet, Text } from 'react-native';
import { DRAFT_LINE } from '@/src/draftNote';

/** Sits above a letter on the screen. */
export const DraftBadge = ({ text = DRAFT_LINE }: { text?: string }) => (
  <Text style={styles.badge} testID="draft-badge">{text}</Text>
);

const styles = StyleSheet.create({
  badge: {
    fontFamily: 'InterBold', fontSize: 12, lineHeight: 17, color: '#690F16', backgroundColor: '#FFF0F0',
    borderRadius: 6, paddingHorizontal: 8, paddingVertical: 5, marginTop: 4, marginBottom: 10, overflow: 'hidden',
  },
});
