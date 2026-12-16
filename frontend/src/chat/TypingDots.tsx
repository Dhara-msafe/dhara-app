/**
 * "DHARA is writing" sign inside the empty answer bubble (owner, 8 Dec).
 * Replaces the old "…" text plus the separate spinner under the chat, so a
 * question shows one calm loading sign in one place.
 */
import React, { useEffect, useRef } from 'react';
import { Animated, Platform, View } from 'react-native';
import { theme } from '@/src/theme';

const DOT = 7;

export function TypingDots({ color = theme.colors.brand }: { color?: string }) {
  const anims = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;

  useEffect(() => {
    const loops = anims.map((a, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 160),
          Animated.timing(a, { toValue: 1, duration: 360, useNativeDriver: Platform.OS !== 'web' }),
          Animated.timing(a, { toValue: 0, duration: 360, useNativeDriver: Platform.OS !== 'web' }),
          Animated.delay((2 - i) * 160),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [anims]);

  return (
    <View
      testID="typing-dots"
      accessibilityRole="progressbar"
      accessibilityLabel="DHARA is writing an answer"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 }}
    >
      {anims.map((a, i) => (
        <Animated.View
          key={i}
          style={{
            width: DOT,
            height: DOT,
            borderRadius: DOT / 2,
            backgroundColor: color,
            opacity: a.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0.9] }),
            transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [0, -3] }) }],
          }}
        />
      ))}
    </View>
  );
}
