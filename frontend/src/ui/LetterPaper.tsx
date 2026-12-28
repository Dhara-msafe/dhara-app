import { StyleSheet, View } from 'react-native';
import { isSubject, letterParts } from '@/src/letterHtml';
import { TextAsWritten } from '@/src/lang/components';
import { theme } from '@/src/theme';

/** A finished letter on the screen, laid out as it will print. */
export const LetterPaper = ({ text, testID }: { text: string; testID?: string }) => (
  <View style={styles.paper} testID={testID}>
    {letterParts(text).map((part, n) => (
      <View key={n} style={[styles.letter, n > 0 && styles.nextLetter]}>
        {!!part.date && <TextAsWritten style={[styles.text, styles.date]} selectable>{part.date}</TextAsWritten>}
        {!!part.heading && <TextAsWritten style={[styles.text, styles.heading]} selectable>{part.heading}</TextAsWritten>}
        {part.paragraphs.map((p, i) => (
          <TextAsWritten key={i} style={[styles.text, isSubject(p) && styles.bold]} selectable>{p}</TextAsWritten>
        ))}
      </View>
    ))}
  </View>
);

const styles = StyleSheet.create({
  paper: { backgroundColor: '#fff', borderRadius: 8, padding: 18, borderWidth: 1, borderColor: theme.colors.border },
  letter: { gap: 14 },
  nextLetter: { marginTop: 24, paddingTop: 24, borderTopWidth: 1, borderTopColor: theme.colors.border },
  text: { fontSize: 14, color: '#1C1C1C', lineHeight: 22, fontFamily: 'Inter' },
  date: { textAlign: 'right' },
  heading: { textAlign: 'center', fontFamily: 'InterBold' },
  bold: { fontFamily: 'InterBold' },
});
