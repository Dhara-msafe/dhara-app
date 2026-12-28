import { StyleSheet, Text, View } from 'react-native';
import { theme } from '@/src/theme';

/** What to do with a finished notice. Beside the letter, not part of it. */
export function HowToSend({ steps, title = 'How to send it' }: { steps: string[]; title?: string }) {
  return (
    <View style={styles.card} testID="draft-how-to-send">
      <Text style={styles.title}>{title}</Text>
      {steps.map((step, i) => (
        <View key={step} style={styles.row}>
          <Text style={styles.text}>{i + 1}.</Text>
          <Text style={[styles.text, { flex: 1 }]}>{step}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.goldSoft, borderRadius: theme.radius.md, borderWidth: 1,
    borderColor: theme.colors.gold, padding: theme.spacing.md, gap: 6,
  },
  title: { color: theme.colors.brand, fontFamily: 'InterBold', fontSize: 13 },
  row: { flexDirection: 'row', gap: 6 },
  text: { color: theme.colors.onSurface, fontFamily: 'Inter', fontSize: 13, lineHeight: 18 },
});
