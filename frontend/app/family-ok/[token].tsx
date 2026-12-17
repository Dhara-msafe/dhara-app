/**
 * Family Journey — the one-tap OK, inside the app (16 Dec 2026, Callistus).
 * Route: /family-ok/<token>
 *
 * Opened from the WhatsApp / email button (Android app link, see
 * app/+native-intent.tsx) or from the "<name> added you as family" push.
 * One big OK, a small "Not now". When she taps OK while signed in, her account
 * is linked so trip alerts also come as app notifications.
 */
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ActivityIndicator, Animated, Easing, Platform } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { theme } from '@/src/theme';
import { useAuth } from '@/src/auth';
import { focusRingStyle } from '@/src/a11yFocus';
import { familyOkAnswer, familyOkInfo, type FamilyOkState } from '@/src/trustedCircle/api';

const c = theme.colors;
const nativeDriver = Platform.OS !== 'web';

export default function FamilyOk() {
  const { token: raw } = useLocalSearchParams<{ token: string }>();
  const okToken = String(raw || '');
  const router = useRouter();
  const { token: authToken } = useAuth();
  const [state, setState] = useState<FamilyOkState | 'loading' | 'error'>('loading');
  const [owner, setOwner] = useState('Your family member');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const a = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let alive = true;
    familyOkInfo(okToken).then(info => {
      if (!alive) return;
      if (!info) { setState('error'); return; }
      setOwner(info.owner_name || 'Your family member');
      setState(info.state);
    });
    return () => { alive = false; };
  }, [okToken]);

  useEffect(() => {
    if (state === 'loading') return;
    a.setValue(0);
    Animated.timing(a, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: nativeDriver }).start();
  }, [state, a]);

  const answer = async (action: 'ok' | 'not_now') => {
    if (busy) return;
    setBusy(true); setErr('');
    try {
      const next = await familyOkAnswer(okToken, action, authToken);
      if (action === 'ok') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setState(next);
    } catch (e: any) {
      setErr(e?.message || 'Could not save your answer. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const cardAnim = {
    opacity: a,
    transform: [
      { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
      { scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) },
    ],
  };

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={styles.bar}>
        <Text style={styles.barTxt}>Family trip updates</Text>
      </View>
      <View style={styles.body}>
        {state === 'loading' ? (
          <ActivityIndicator color={c.navy} style={{ marginTop: 40 }} />
        ) : (
          <Animated.View style={[styles.card, cardAnim]} testID="family-ok-card">
            {state === 'open' ? (
              <>
                <View style={styles.av}><Text style={styles.avTxt}>{owner.slice(0, 1).toUpperCase()}</Text></View>
                <Text style={styles.title}>{owner} added you as family for trips</Text>
                <Text style={styles.sub}>Tap OK and you&rsquo;ll get a message when {owner}:</Text>
                <View style={styles.list}>
                  <Text style={styles.li}>✅  reaches the place</Text>
                  <Text style={styles.li}>⏰  misses a check-in</Text>
                  <Text style={styles.li}>🆘  asks for help</Text>
                </View>
                <Pressable
                  style={(s) => [styles.ok, busy && { opacity: 0.7 }, focusRingStyle(s)]}
                  onPress={() => answer('ok')}
                  disabled={busy}
                  testID="family-ok-yes"
                  accessibilityRole="button"
                  accessibilityLabel={`OK, send me ${owner}'s trip updates`}
                >
                  {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.okTxt}>OK</Text>}
                </Pressable>
                <Pressable onPress={() => answer('not_now')} disabled={busy} testID="family-ok-not-now" accessibilityRole="button" accessibilityLabel="Not now" hitSlop={10}>
                  <Text style={styles.no}>Not now</Text>
                </Pressable>
                {err ? <Text style={styles.err}>{err}</Text> : null}
                <Text style={styles.small}>
                  {authToken
                    ? `Updates come as DHARA notifications. ${owner} can remove you at any time.`
                    : 'Updates come on WhatsApp or email. To stop, reply STOP on WhatsApp.'}
                </Text>
              </>
            ) : state === 'accepted' ? (
              <>
                <Text style={styles.big}>✅</Text>
                <Text style={styles.title}>You&rsquo;re all set</Text>
                <Text style={styles.sub}>
                  You&rsquo;ll get a message when {owner} reaches the place, misses a check-in, or asks for help.
                </Text>
              </>
            ) : state === 'declined' ? (
              <>
                <Text style={styles.title}>Okay, no messages</Text>
                <Text style={styles.sub}>You will not be contacted about {owner}&rsquo;s trips. {owner} can send you a new link any time.</Text>
              </>
            ) : state === 'expired' ? (
              <>
                <Text style={styles.title}>This link has expired</Text>
                <Text style={styles.sub}>Ask {owner} to tap &ldquo;Send again&rdquo; in DHARA for a fresh one.</Text>
              </>
            ) : (
              <>
                <Text style={styles.title}>This link is no longer open</Text>
                <Text style={styles.sub}>Nothing has been shared with you, and you do not need to do anything.</Text>
              </>
            )}
            {state !== 'open' ? (
              <Pressable style={(s) => [styles.home, focusRingStyle(s)]} onPress={() => router.replace('/')} testID="family-ok-home" accessibilityRole="button" accessibilityLabel="Go to DHARA home">
                <Text style={styles.homeTxt}>Go to DHARA</Text>
              </Pressable>
            ) : null}
          </Animated.View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: c.background },
  bar: { backgroundColor: c.navy, paddingHorizontal: 18, paddingVertical: 16 },
  barTxt: { color: '#fff', fontFamily: theme.fonts.displayBold, fontSize: 19 },
  body: { flex: 1, padding: 18 },
  card: {
    backgroundColor: c.surface, borderRadius: 22, borderWidth: 1, borderColor: c.border,
    padding: 24, alignItems: 'center', marginTop: 8,
  },
  av: { width: 84, height: 84, borderRadius: 42, backgroundColor: '#E9EEF6', alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  avTxt: { fontFamily: theme.fonts.displayBold, fontSize: 34, color: c.navy },
  title: { fontFamily: theme.fonts.displayBold, fontSize: 22, lineHeight: 28, color: c.ink, textAlign: 'center' },
  sub: { fontFamily: theme.fonts.body, fontSize: 15, lineHeight: 22, color: c.onSurfaceSecondary, textAlign: 'center', marginTop: 10 },
  list: { alignSelf: 'stretch', paddingHorizontal: 8, marginTop: 14, gap: 6 },
  li: { fontFamily: theme.fonts.body, fontSize: 15, color: c.ink },
  ok: { alignSelf: 'stretch', backgroundColor: c.navy, borderRadius: 16, minHeight: 56, alignItems: 'center', justifyContent: 'center', marginTop: 20 },
  okTxt: { color: '#fff', fontFamily: theme.fonts.displayBold, fontSize: 19 },
  no: { fontFamily: theme.fonts.body, fontSize: 15, color: c.onSurfaceSecondary, textDecorationLine: 'underline', marginTop: 14 },
  err: { fontFamily: theme.fonts.body, fontSize: 13, color: '#B42318', marginTop: 10, textAlign: 'center' },
  small: { fontFamily: theme.fonts.body, fontSize: 12.5, lineHeight: 18, color: c.muted, textAlign: 'center', marginTop: 16 },
  big: { fontSize: 44, marginBottom: 6 },
  home: { marginTop: 18, borderWidth: 1, borderColor: c.borderStrong, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 24 },
  homeTxt: { fontFamily: theme.fonts.bodySemiBold, fontSize: 15, color: c.navy },
});
