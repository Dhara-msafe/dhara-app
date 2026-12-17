/**
 * Soft entrance for cards and banners (17 Dec 2026, Callistus: "buttery
 * smooth on Android too"). Opacity + a 6 px rise, on the native UI thread
 * (useNativeDriver), so it stays smooth on cheaper Android phones. Change
 * `animKey` to play it again when the content switches.
 */
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, type StyleProp, type ViewStyle } from 'react-native';

export function FadeIn({ children, animKey, style, duration = 260 }: {
  children: React.ReactNode; animKey?: string | number; style?: StyleProp<ViewStyle>; duration?: number;
}) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    v.setValue(0);
    Animated.timing(v, { toValue: 1, duration, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [animKey, v, duration]);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}
