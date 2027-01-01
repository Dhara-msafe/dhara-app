/**
 * D-42: the Google Play "prominent disclosure" for background location,
 * shown before the first journey (29 Dec 2026; again each time until she
 * agrees), BEFORE any OS permission dialog. Play policy requires
 * an in-app disclosure that names the data, the use, and that collection
 * happens while the app is closed or not in use — shown ahead of the
 * runtime permission request. Declining falls back to the existing
 * in-app-only sharing; it never blocks the journey.
 */
import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { focusRingStyle } from '@/src/a11yFocus';

const c = theme.colors;

export function BgTrackingDisclosure({ visible, atSetup = false, onAgree, onDecline, onDismiss }: {
  visible: boolean;
  /** Shown on the first set-up screen, before any journey is planned. */
  atSetup?: boolean;
  /** User agreed — the OS permission dialogs may now be shown. */
  onAgree: () => void;
  /** User declined — journey continues with in-app-only sharing. */
  onDecline: () => void;
  /** The cross and the phone's Back button. Default: same as declining. */
  onDismiss?: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss ?? onDecline}>
      <View style={styles.backdrop}>
        <View style={styles.sheet} testID="headout-bg-disclosure" accessibilityViewIsModal>
          <Pressable
            testID="headout-bg-disclosure-close"
            style={(s) => [styles.cross, focusRingStyle(s)]}
            onPress={onDismiss ?? onDecline}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <Ionicons name="close" size={24} color={c.navy} />
          </Pressable>
          <Ionicons name="navigate-circle-outline" size={34} color={c.navy} />
          <Text style={styles.title}>Share your live journey?</Text>
          {/* Play prominent-disclosure wording: data type, purpose, and the
              closed/not-in-use clause, in the user's own terms. */}
          <Text style={styles.body}>
            {atSetup
              ? 'DHARA collects location data to share your live location with the Trusted Circle members you pick, only during a Head Out journey you start, even when the app is closed or not in use.'
              : 'DHARA collects location data to share your live location with the Trusted Circle members you picked for this journey — even when the app is closed or not in use.'}
          </Text>
          <Text style={styles.bodyMuted}>
            A notification stays visible the whole time. Sharing stops
            when you arrive or end the journey.
          </Text>
          {atSetup && <Text style={styles.body}>{'If you agree, tap "Allow all the time" on the next screen.'}</Text>}
          <Pressable
            testID="headout-bg-disclosure-agree"
            style={(s) => [styles.agreeBtn, focusRingStyle(s)]}
            onPress={onAgree}
            accessibilityRole="button"
            accessibilityLabel="Agree. Share my live location during a journey, even when the app is closed"
          >
            <Text style={styles.agreeTxt}>Agree</Text>
          </Pressable>
          <Pressable
            testID="headout-bg-disclosure-decline"
            style={(s) => [styles.declineBtn, focusRingStyle(s)]}
            onPress={onDecline}
            accessibilityRole="button"
            accessibilityLabel="No — only share while the app is open"
          >
            <Text style={styles.declineTxt}>No — only while the app is open</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(16,24,40,0.5)', justifyContent: 'center', padding: 24 },
  sheet: { backgroundColor: c.surface, borderRadius: 16, padding: 22, gap: 10, alignItems: 'center' },
  cross: { position: 'absolute', top: 6, right: 6, width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  title: { fontFamily: theme.fonts.bodyBold, fontSize: 18, color: c.ink, textAlign: 'center' },
  body: { fontFamily: theme.fonts.body, fontSize: 14.5, color: c.ink, lineHeight: 21, textAlign: 'center' },
  bodyMuted: { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted, lineHeight: 19, textAlign: 'center' },
  agreeBtn: { alignSelf: 'stretch', backgroundColor: c.navy, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  agreeTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: '#fff' },
  declineBtn: { alignSelf: 'stretch', minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  declineTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.muted },
});
