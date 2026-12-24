import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

/** Shows the finished letter on the page, exactly as it will print. */
export const LetterView = ({ html, title }: { html: string; title: string }) => (
  <View style={s.box}><WebView testID="missing-letter" accessibilityLabel={title} originWhitelist={['about:*']} source={{ html }} javaScriptEnabled={false} nestedScrollEnabled style={s.web} /></View>
);
const s = StyleSheet.create({ box: { height: 520, borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: '#D8CCB0' }, web: { flex: 1, backgroundColor: '#FFFFFF' } });
