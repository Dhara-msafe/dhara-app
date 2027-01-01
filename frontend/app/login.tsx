import { useEffect, useState } from 'react';
import { googleSignInHidden } from '@/src/firebaseAuth';
import { View, Text, TextInput, Pressable, StyleSheet, ActivityIndicator, KeyboardAvoidingView, ScrollView, Platform, Image } from 'react-native';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { useRouter, useLocalSearchParams, Link } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/src/auth';
import { EMAIL_CODE_REQUIRED, getPendingEmailCode } from '@/src/emailCodePending';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { consentVersionKey, isCurrentConsent } from '@/src/consentStorage';
import { setUnder18 } from '@/src/under18';
import { theme } from '@/src/theme';
import { SosPill112 } from '@/src/ui/kit';
import { trackEvent } from '@/src/analytics';
// NF-UI-REV-05 (Group F, DHARA UI Revision v2.2.1): presentation-only
// rollback flag + visible keyboard-focus ring. Zero changes to login(),
// loginWithGoogle(), continueAsGuest(), validation, or session handling.
import { UI_REVISION_V1 } from '@/src/designRevision';
import { focusRingStyle } from '@/src/a11yFocus';

const CREAM = '#FFFCF8';

export default function Login() {
  const { login, loginWithGoogle, continueAsGuest, sessionExpired, clearSessionExpired, accountDeletedNotice, googleError, clearGoogleError } = useAuth();
  const router = useRouter();
  // returnTo: deep-link callers (e.g. GuardianScreen) pass the screen the user
  // should land on after signing in.  router.replace() removes the login screen
  // from the back-stack so pressing Back doesn't loop through the login screen.
  const { returnTo, accountDeleted, deleteOn } = useLocalSearchParams<{ returnTo?: string; accountDeleted?: string; deleteOn?: string }>();
  const _postLoginNav = () => router.replace((returnTo as any) || '/(tabs)/home');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [guestLoading, setGuestLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [minorBlocked, setMinorBlocked] = useState(false);
  // W1-J04: show why a Google sign-in on the web did not complete.
  useEffect(() => {
    if (!googleError) return;
    setError(googleError.message);
    setMinorBlocked(googleError.minor);
    clearGoogleError();
  }, [googleError, clearGoogleError]);

  // B-91: arriving here right after deleting the account can race with some
  // other screen's in-flight request on the now-invalid token, which flags
  // sessionExpired and would otherwise show "Your session has expired" --
  // misleading, since the user chose to delete their account. Clear it on
  // mount as a second guard (settings.tsx already clears it before
  // navigating here) so the deliberate-deletion notice below is always what
  // shows, never the session-expired one.
  // B-91 (17 Nov): the link flag can be lost when another redirect reaches
  // /login first, so the auth-state notice counts too.
  const showAccountDeleted = accountDeleted === '1' || accountDeletedNotice;
  useEffect(() => {
    if (showAccountDeleted) clearSessionExpired();
  }, [showAccountDeleted, sessionExpired, clearSessionExpired]);

  const onSubmit = async () => {
    setError(null);
    // W1-J03: check the form first. An empty or malformed entry used to reach
    // the server, show a technical validation message, and (empty password)
    // count as a failed attempt towards the 5-try lock.
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError('Please enter a valid email address.'); return; }
    if (!password) { setError('Please enter your password.'); return; }
    clearSessionExpired();
    setLoading(true);
    try {
      await login(email.trim(), password);
      _postLoginNav();
    } catch (e: any) {
      // 30 Dec: every password sign-in asks for the code we just emailed.
      if (e?.code === EMAIL_CODE_REQUIRED) {
        router.push({ pathname: '/verify-email', params: { next: (returnTo as any) || '', ...(getPendingEmailCode()?.login ? { mode: 'login' } : {}) } } as any);
        return;
      }
      setMinorBlocked(e?.code === 'minor_blocked');
      setError(e?.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const onGoogleSignIn = async () => {
    setError(null);
    clearSessionExpired();
    setGoogleLoading(true);
    try {
      // W1-J04: only move on when sign-in finished; cancelling the Google
      // chooser now simply stays on this screen.
      if (await loginWithGoogle()) _postLoginNav();
    } catch (e: any) {
      setMinorBlocked(e?.code === 'minor_blocked');
      setError(e?.message || 'Google sign-in failed');
    } finally {
      setGoogleLoading(false);
    }
  };

  const onGuestContinue = async () => {
    setError(null);
    clearSessionExpired();
    // 22 Nov (Vivek): a guest is a new person on this device. If nobody has
    // consented since the last sign-out, show the privacy notice first; it
    // starts the guest session after Accept.
    const given = await AsyncStorage.getItem(consentVersionKey(undefined)).catch(() => null);
    if (!isCurrentConsent(given, undefined)) {
      router.push({ pathname: '/consent', params: { next: 'guest' } } as any);
      return;
    }
    setGuestLoading(true);
    try {
      await continueAsGuest();
      trackEvent('guest_started');
      _postLoginNav();
    } catch (e: any) {
      setError(e?.message || 'Could not start guest session');
    } finally {
      setGuestLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} testID="login-screen">
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
        {/* 11 Dec (Callistus): SOS 112 in a slim top row (no empty band), then
            the logo and the sign-in card centred like before, sitting a little
            above the middle (styles.middle). */}
        <View style={styles.topRow}>
          <SosPill112 testID="login-sos" />
        </View>
        <View style={styles.middle}>
        <Image source={require('../assets/images/dhara_mark.png')} style={styles.logo} resizeMode="contain" />
        <Text style={styles.tag}>Know your rights. Speak them.</Text>

          <View style={styles.card}>
            {/* 21 Nov (Vivek): neutral greeting for new and returning users, centred. */}
            <Text style={[styles.heading, styles.centred]}>Welcome to DHARA</Text>
            <Text style={[styles.sub, styles.centred]}>Sign in or Create an account</Text>

            {showAccountDeleted ? (
              <View style={styles.accountDeletedBanner} testID="account-deleted-banner">
                <Ionicons name="checkmark-circle-outline" size={18} color={theme.colors.brand} />
                <Text style={styles.accountDeletedText}>
                  {accountDeletedNotice === 'guest' ? 'Your questions have been deleted.' : `Your account will be deleted on ${typeof deleteOn === 'string' && deleteOn ? deleteOn : 'the 30th day from today'}. Changed your mind? Sign in before then to keep it.`}
                </Text>
              </View>
            ) : sessionExpired && (
              <View style={styles.sessionExpiredBanner} testID="session-expired-banner">
                <Ionicons name="alert-circle-outline" size={18} color={theme.colors.error} />
                <Text style={styles.sessionExpiredText}>
                  Your session has expired — please sign in again.
                </Text>
              </View>
            )}

            <Text style={styles.label}>Email</Text>
            <TextInput
              testID="login-email-input"
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              placeholderTextColor={UI_REVISION_V1 ? theme.colors.onSurfaceSecondary : theme.colors.onSurfaceTertiary}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              accessibilityLabel="Email address"
            />

            <Text style={styles.label}>Password</Text>
            <View style={styles.pwWrap}>
              <TextInput
                testID="login-password-input"
                style={styles.pwInput}
                value={password}
                onChangeText={setPassword}
                // 21 Nov (Vivek): empty box, no dot placeholder; typed text is still hidden.
                secureTextEntry={!showPassword}
                accessibilityLabel="Password"
              />
              <Pressable
                testID="toggle-password-visibility"
                onPress={() => setShowPassword(v => !v)}
                hitSlop={8}
                style={(s) => [styles.eyeBtn, focusRingStyle(s)]}
                accessibilityRole="button"
                accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                accessibilityState={{ expanded: showPassword }}
              >
                <Ionicons
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={20}
                  color={theme.colors.onSurfaceTertiary}
                />
              </Pressable>
            </View>

            {error && <Text style={styles.error} testID="login-error">{error}</Text>}
            {minorBlocked && (
              <View testID="login-minor-help" style={{ flexDirection: 'row', gap: 16, marginTop: 8 }}>
                <Pressable onPress={() => router.push('/emergency')} accessibilityRole="button" accessibilityLabel="Emergency helplines" style={(s) => [focusRingStyle(s)]} hitSlop={8}>
                  <Text style={{ color: theme.colors.primary, fontFamily: 'InterSemiBold'}}>Emergency helplines</Text>
                </Pressable>
              </View>
            )}

            <Pressable
              testID="login-submit-button"
              style={(s) => [styles.btn, loading && { opacity: 0.6 }, focusRingStyle(s)]}
              disabled={loading}
              onPress={onSubmit}
              accessibilityRole="button"
              accessibilityLabel="Sign in"
              accessibilityState={{ disabled: loading, busy: loading }}
            >
              {loading ? <ActivityIndicator color={theme.colors.onBrandPrimary} /> : <Text style={styles.btnText}>Sign In</Text>}
            </Pressable>

            {/* 21 Nov (Vivek): Forgot password sits right under Sign In. */}
            {/* The wrapper carries the layout: on web, Link asChild drops a
                Pressable's style function, so it was never centred or spaced. */}
            <View style={styles.forgotWrap}>
              <Link href="/forgot-password" asChild>
                <Pressable testID="go-to-forgot-password" style={(s) => [styles.forgotTap, focusRingStyle(s)]} accessibilityRole="link" accessibilityLabel="Forgot password?">
                  <Text style={styles.forgotLink}>Forgot password?</Text>
                </Pressable>
              </Link>
            </View>

            {/* ── Divider ── 11 Dec: a light "or continue with" line, then
                a round Google button instead of a full-width one. */}
            {!googleSignInHidden() && (<>
            <View style={styles.dividerRow}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerText}>or continue with</Text>
              <View style={styles.dividerLine} />
            </View>

            {/* ── Google Sign-In ── */}
            <Pressable
              testID="google-signin-button"
              style={(s) => [styles.googleBtn, googleLoading && { opacity: 0.6 }, focusRingStyle(s)]}
              disabled={googleLoading}
              onPress={onGoogleSignIn}
              accessibilityRole="button"
              accessibilityLabel="Continue with Google"
              accessibilityState={{ disabled: googleLoading, busy: googleLoading }}
            >
              {googleLoading ? (
                <ActivityIndicator color={theme.colors.onSurface} size="small" />
              ) : (
                <Ionicons name="logo-google" size={22} color="#DB4437" />
              )}
            </Pressable>

            </>)}

            <View style={styles.row}>
              <Text style={styles.rowLead}>New here? </Text>
              <Link href="/signup" asChild>
                <Pressable testID="go-to-signup" style={(s) => [styles.signupLink, focusRingStyle(s)]} accessibilityRole="link" accessibilityLabel="Create an account"><Text style={styles.link}>Create an account</Text></Pressable>
              </Link>
            </View>
          </View>

          {/* ── Guest Mode ── 11 Dec (Callistus): no second card; a light outlined
              button on navy + one small line, so the screen has one card only. */}
          <View style={styles.guestWrap} testID="guest-mode-card">
            <Pressable
              testID="continue-as-guest-button"
              style={(s) => [styles.guestBtn, guestLoading && { opacity: 0.6 }, focusRingStyle(s)]}
              disabled={guestLoading}
              onPress={onGuestContinue}
              accessibilityRole="button"
              accessibilityLabel="Continue as guest"
              accessibilityState={{ disabled: guestLoading, busy: guestLoading }}
            >
              {guestLoading ? (
                <ActivityIndicator color={CREAM} size="small" />
              ) : (
                <>
                  <Ionicons name="person-outline" size={17} color={CREAM} />
                  <Text style={styles.guestBtnText}>Continue as guest</Text>
                </>
              )}
            </Pressable>
            <Text style={styles.guestBody}>Ask legal questions free, no account needed.</Text>
            {/* 14 Dec 2026 (Callistus): a clear way in for under-18s. */}
            <Pressable testID="login-under18-link" onPress={() => { void setUnder18(true); router.replace('/under-18' as any); }} accessibilityRole="link" accessibilityLabel="Under 18? See what you can use" style={(s) => [{ paddingVertical: 8, alignItems: 'center' }, focusRingStyle(s)]}>
              <Text style={styles.guestBody}>Under 18? <Text style={{ textDecorationLine: 'underline' }}>See what you can use</Text></Text>
            </Pressable>
          </View>

          </View>
          <Text style={styles.footer}>Truth • Non-violence • Rights</Text>
          <Text testID="login-copyright" style={styles.copyright}>© {new Date().getFullYear()} Calviltech Digital Solutions Pvt Ltd</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.dhara.navy },
  scroll: { flexGrow: 1, paddingHorizontal: theme.spacing.lg, paddingTop: theme.spacing.sm, paddingBottom: theme.spacing.lg },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' },
  // Centred block. 11 Dec (Callistus): a bit lower than before: space under the SOS row,
  // and only a small lift above centre.
  middle: { flexGrow: 1, justifyContent: 'center', paddingTop: theme.spacing.lg, paddingBottom: theme.spacing.md },
  // DHARA icon mark — 1024×1024 transparent RGBA PNG; renders directly on navy background
  logo: { width: 84, height: 84, alignSelf: 'center' },
  brand: { fontFamily: theme.fonts.brand, fontSize: 18, color: theme.colors.onBrandPrimary, letterSpacing: 1.1 },
  // Tagline: gold-on-navy — 6.29:1 ✅ WCAG AA
  tag: { color: theme.dhara.gold, textAlign: 'center', marginTop: 6, fontSize: 12, fontFamily: 'InterSemiBold'},
  // A bit rounder (11 Dec). No coloured top edge: Callistus said it looks AI-made.
  card: { backgroundColor: theme.colors.surface, borderRadius: 22, paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.lg, marginTop: 28 },
  heading: { fontFamily: theme.fonts.display, fontSize: 18, color: theme.colors.onSurface, fontWeight: '700' },
  sub: { color: theme.colors.onSurfaceSecondary, marginTop: 2, fontSize: 12 },
  centred: { textAlign: 'center' },
  label: { color: theme.colors.onSurfaceSecondary, marginTop: theme.spacing.md, marginBottom: 6, fontSize: 12, fontFamily: 'InterSemiBold'},
  input: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md, paddingHorizontal: theme.spacing.md, paddingVertical: 10, minHeight: 44, fontFamily: 'Inter', fontSize: 14, color: theme.colors.onSurface, backgroundColor: theme.colors.paper },
  pwWrap: { flexDirection: 'row', alignItems: 'center', overflow: 'hidden', borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md, backgroundColor: theme.colors.paper },
  // minWidth 0 lets the field shrink, so the eye button stays inside the box.
  pwInput: { flex: 1, minWidth: 0, paddingHorizontal: theme.spacing.md, paddingVertical: 10, minHeight: 44, fontFamily: 'Inter', fontSize: 14, color: theme.colors.onSurface },
  eyeBtn: { paddingHorizontal: theme.spacing.md, paddingVertical: 10, justifyContent: 'center', alignItems: 'center' },
  btn: { backgroundColor: theme.colors.brand, paddingVertical: theme.spacing.md, borderRadius: theme.radius.md, alignItems: 'center', justifyContent: 'center', marginTop: theme.spacing.lg, minHeight: 46 },
  btnText: { color: theme.colors.onBrandPrimary, fontFamily: 'InterBold', fontSize: 14 },
  // 21 Nov: 16px (spacing.lg) between each element below Sign In.
  dividerRow: { flexDirection: 'row', alignItems: 'center', marginTop: theme.spacing.sm, marginBottom: theme.spacing.md, gap: 10 },
  dividerLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: theme.colors.border },
  dividerText: { color: theme.colors.onSurfaceTertiary, fontSize: 11, fontFamily: 'InterMedium', letterSpacing: 0.3 },
  googleBtn: { alignSelf: 'center', width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.paper },
  // 21 Nov: centre the row so the plain text and the link sit on one line.
  row: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: theme.spacing.sm },
  rowLead: { color: theme.colors.onSurfaceSecondary, fontSize: 13 },
  // "Create an account" link: navy-on-cream — 11.92:1 ✅ + underline for link affordance
  link: { color: theme.dhara.textPrimary, fontFamily: 'InterBold', fontSize: 13, textDecorationLine: 'underline' },
  // 21 Nov: centred under Sign In, with a little more space above it.
  forgotWrap: { alignItems: 'center', justifyContent: 'center', marginTop: theme.spacing.xs },
  forgotTap: { padding: 6, minHeight: UI_REVISION_V1 ? 44 : undefined, justifyContent: 'center' },
  // "Forgot password?": navy-on-cream — 11.92:1 ✅ (already had underline)
  forgotLink: { color: theme.dhara.textPrimary, fontFamily: 'InterSemiBold', fontSize: 12, textDecorationLine: 'underline' },
  // NF-UI-REV-05: this link had zero padding/touch-target before — under 44px.
  signupLink: { minHeight: UI_REVISION_V1 ? 44 : undefined, justifyContent: 'center', paddingVertical: 6 },
  error: { color: theme.colors.error, marginTop: theme.spacing.md },
  guestWrap: { marginTop: theme.spacing.lg, alignItems: 'stretch' },
  guestBody: { color: 'rgba(255,252,248,0.72)', fontFamily: 'Inter', fontSize: 11.5, textAlign: 'center', marginTop: theme.spacing.sm, lineHeight: 15 },
  guestBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1.5, borderColor: 'rgba(232,185,86,0.65)', borderRadius: theme.radius.md, paddingVertical: 10, minHeight: 46, backgroundColor: 'transparent' },
  guestBtnText: { color: CREAM, fontFamily: 'InterBold', fontSize: 13.5 },
  sessionExpiredBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    backgroundColor: '#FDECEA',
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    marginTop: theme.spacing.md,
  },
  sessionExpiredText: { color: theme.colors.error, flex: 1, fontSize: 12, fontFamily: 'InterSemiBold'},
  accountDeletedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    backgroundColor: '#EDFAF2',
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    marginTop: theme.spacing.md,
  },
  accountDeletedText: { color: theme.colors.brand, flex: 1, fontSize: 12, fontFamily: 'InterSemiBold'},
  // Footer Sanskrit: gold-on-navy — 6.29:1 ✅
  footer: { textAlign: 'center', color: theme.dhara.gold, marginTop: theme.spacing.lg, fontSize: 12, letterSpacing: 2 },
  // Copyright: textOnNavyMuted (gold) on navy — 6.29:1 ✅  — NOT a raw gray (#64788A fails)
  copyright: { textAlign: 'center', color: theme.dhara.textOnNavyMuted, marginTop: theme.spacing.xs, fontFamily: 'Inter', fontSize: 12, letterSpacing: 0.5 },
});
