import { StyleSheet, Text } from 'react-native';
import { DRAFT_LINE } from '@/src/draftNote';

/** Sits above a letter on the screen, the same words that print with it. */
export const DraftBadge = () => (
  <Text style={styles.badge} testID="draft-badge">{DRAFT_LINE}</Text>
);

const styles = StyleSheet.create({
  badge: {
    fontFamily: 'InterBold', fontSize: 12, lineHeight: 17, color: '#690F16', backgroundColor: '#FFF0F0',
    borderRadius: 6, paddingHorizontal: 8, paddingVertical: 5, marginTop: 4, marginBottom: 10, overflow: 'hidden',
  },
});
