/**
 * Soft colour behind the Ask chat (owner, 6 Dec). Glass needs something
 * behind it to look like glass, so the conversation sits on a faint wash of
 * the same gold and blue light as the listening orb. Decorative only.
 */
import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

/* eslint-disable-next-line @typescript-eslint/no-require-imports */
const GLOW = require('../../assets/images/voice/orb_halo.png');

export function ChatBackdrop() {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="chat-backdrop" aria-hidden>
      <LinearGradient
        colors={['#FFFAF2', '#FDF4E3', '#FCF6EC']}
        locations={[0, 0.5, 1]}
        style={StyleSheet.absoluteFill}
      />
      <Image source={GLOW} style={[s.glow, { top: -110, right: -170, opacity: 0.6 }]} />
      <Image source={GLOW} style={[s.glow, { bottom: -150, left: -190, opacity: 0.38 }]} />
    </View>
  );
}

const s = StyleSheet.create({
  glow: { position: 'absolute', width: 440, height: 440 },
});
