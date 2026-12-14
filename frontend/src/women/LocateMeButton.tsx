/**
 * Round "my location" button that sits on a map (14 Dec 2026, Callistus):
 * "a small blue bubble ... which every map has; when clicked it comes to my
 * location directly". It only moves the map view; it never moves a pin.
 */
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export function LocateMeButton({ onPress, hasFix, testID = 'map-locate-me' }: { onPress: () => void; hasFix: boolean; testID?: string }) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="Go to my location"
      style={({ pressed }) => [styles.btn, pressed && { opacity: 0.85 }]}
    >
      <View style={styles.inner}>
        <Ionicons name={hasFix ? 'locate' : 'locate-outline'} size={22} color="#1A73E8" />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    position: 'absolute', right: 10, bottom: 10, width: 44, height: 44, borderRadius: 22,
    backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 4,
  },
  inner: { alignItems: 'center', justifyContent: 'center' },
});
