/**
 * 12 Dec 2026 (Callistus): "Enter the 6-digit code sent to your email".
 *
 * Opens after Create account (and after signing in to an account that never
 * entered its code). The account is signed in only when the right code is
 * entered. 30 Dec 2026: also every time someone signs in with their email and
 * password. Firebase's proof is kept in memory (src/emailCodePending.ts).
 */
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet, ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/src/auth';
import { theme } from '@/src/theme';
import { SosPill112, useLightStatusBar } from '@/src/ui/kit';
import { getPendingEmailCode, cleanCode } from '@/src/emailCodePending';

const CODE_LENGTH = 6;

export default function VerifyEmail() {
  useLightStatusBar();
  const router = useRouter();
  const { next, mode } = useLocalSearchParams<{ next?: string; mode?: string }>();
  const { verifyEmailCode, resendEmailCode } = useAuth();
  const pending = getPendingEmailCode();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    pending && !pending.sent ? "We couldn't send the code just now. Tap Resend code." : null,
  );
  const [info, setInfo] = useState<string | null>(null);
  const [wait, setWait] = useState(pending?.resendAfterSeconds ?? 30);
  const [resending, setResending] = useState(false);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const submitting = useRef(false);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(w => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const goNext = () => {
    // 12 Dec: then "A few more details" (phone, date of birth, gender).
    const after = next === 'onboarding' ? '/state?onboarding=1'
      : (typeof next === 'string' && next.startsWith('/')) ? next : '/(tabs)/home';
    // Signing in again: straight in. The profile step asks by itself if needed.
    if (login) { router.replace(after as any); return; }
    router.replace({ pathname: '/complete-profile', params: { next: after } } as any);
  };
  // Kept from the first render: a finished code clears `pending`.
  const [login] = useState(pending?.login === true || mode === 'login');

  const submit = async (value: string) => {
    if (submitting.current || value.length !== CODE_LENGTH) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await verifyEmailCode(value);
      goNext();
    } catch (e: any) {
      setError(e?.message || 'That code did not work. Please try again.');
      setCode('');
      inputRef.current?.focus();
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const onChange = (raw: string) => {
    const v = cleanCode(raw);
    setCode(v);
    if (error) setError(null);
    if (v.length === CODE_LENGTH) void submit(v);
  };

  const onResend = async () => {
    if (wait > 0 || resending) return;
    setResending(true);
    setError(null);
    setInfo(null);
    try {
      setInfo(await resendEmailCode());
      setWait(30);
    } catch (e: any) {
      setError(e?.message || 'Could not send a new code. Please try again.');
    } finally {
      setResending(false);
    }
  };

  const signInAgain = () => router.replace('/login');

  return (
    <SafeAreaView style={styles.safe} testID="verify-email-screen">
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.topRow}>
            <Pressable
              testID="verify-back"
              onPress={() => (router.canGoBack() ? router.back() : router.replace(login ? '/login' : '/signup'))}
              style={styles.back}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <Ionicons name="chevron-back" size={20} color={theme.colors.onBrandPrimary} />
              <Text style={styles.backText}>Back</Text>
            </Pressable>
            <SosPill112 testID="verify-sos" />
          </View>

          {/* 12 Dec (Callistus): the card sits in the middle of the screen. */}
          <View style={styles.middle}>
          <View style={styles.card}>
            <View style={styles.iconWrap}>
              <Ionicons name="mail-open-outline" size={26} color={theme.colors.brand} />
            </View>
            <Text style={styles.heading}>Check your email</Text>

            {pending ? (
              <>
                <Text style={styles.sub}>
                  Enter the 6-digit code we sent to{'\n'}
                  <Text style={styles.email}>{pending.emailHint}</Text>
                </Text>

                <Pressable onPress={() => inputRef.current?.focus()} style={styles.boxes} accessibilityLabel="6-digit code">
                  {Array.from({ length: CODE_LENGTH }).map((_, i) => {
                    const filled = i < code.length;
                    const active = i === code.length && !busy;
                    return (
                      <View key={i} style={[styles.box, filled && styles.boxFilled, active && styles.boxActive, !!error && styles.boxError]}>
                        <Text style={styles.digit}>{code[i] ?? ''}</Text>
                      </View>
                    );
                  })}
                  <TextInput
                    ref={inputRef}
                    testID="verify-code-input"
                    value={code}
                    onChangeText={onChange}
                    keyboardType="number-pad"
                    textContentType="oneTimeCode"
                    autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
                    maxLength={CODE_LENGTH + 4}
                    autoFocus
                    editable={!busy}
                    caretHidden
                    style={styles.hiddenInput}
                  />
                </Pressable>

                {error ? <Text style={styles.error} testID="verify-error">{error}</Text> : null}
                {info ? <Text style={styles.info}>{info}</Text> : null}

                <Pressable
                  testID="verify-submit"
                  onPress={() => submit(code)}
                  disabled={busy || code.length !== CODE_LENGTH}
                  style={[styles.btn, (busy || code.length !== CODE_LENGTH) && styles.btnOff]}
                >
                  {busy ? <ActivityIndicator color={theme.colors.onBrandPrimary} /> : <Text style={styles.btnText}>{login ? 'Sign in' : 'Verify email'}</Text>}
                </Pressable>

                <View style={styles.row}>
                  <Text style={styles.rowLead}>Didn't get it? </Text>
                  <Pressable testID="verify-resend" onPress={onResend} disabled={wait > 0 || resending} hitSlop={8}>
                    <Text style={[styles.link, (wait > 0 || resending) && styles.linkOff]}>
                      {resending ? 'Sending…' : wait > 0 ? `Resend code in 0:${String(wait).padStart(2, '0')}` : 'Resend code'}
                    </Text>
                  </Pressable>
                </View>
                <Text style={styles.hint}>Check your spam or promotions folder too. The code works for 10 minutes.</Text>

                <Pressable testID="verify-change-email" onPress={() => router.replace(login ? '/login' : '/signup')} style={styles.changeEmail} hitSlop={8}>
                  <Text style={styles.changeEmailText}>Use a different email</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Text style={styles.sub}>
                  {login ? 'Please sign in again with your email and password.'
                    : "This step timed out. Sign in with the email and password you just chose, and we'll send you a new code."}
                </Text>
                <Pressable testID="verify-sign-in" onPress={signInAgain} style={styles.btn}>
                  <Text style={styles.btnText}>Go to sign in</Text>
                </Pressable>
              </>
            )}
          </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.brand },
  scroll: { flexGrow: 1, paddingHorizontal: theme.spacing.lg, paddingTop: theme.spacing.sm, paddingBottom: theme.spacing.lg },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  back: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 },
  backText: { color: theme.colors.onBrandPrimary, fontSize: 12, fontFamily: 'InterSemiBold' },
  card: { backgroundColor: theme.colors.surface, borderRadius: 22, paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.xl, alignItems: 'center' },
  middle: { flex: 1, justifyContent: 'center', paddingBottom: 44 },
  iconWrap: { width: 56, height: 56, borderRadius: 28, backgroundColor: theme.colors.surfaceSecondary, alignItems: 'center', justifyContent: 'center', marginBottom: theme.spacing.md },
  heading: { fontFamily: theme.fonts.display, fontSize: 20, color: theme.colors.onSurface, fontWeight: '700', textAlign: 'center' },
  sub: { color: theme.colors.onSurfaceSecondary, marginTop: 6, fontSize: 13, lineHeight: 19, textAlign: 'center', fontFamily: 'Inter' },
  email: { color: theme.colors.onSurface, fontFamily: 'InterSemiBold' },
  boxes: { flexDirection: 'row', gap: 8, marginTop: theme.spacing.lg, position: 'relative' },
  box: { width: 44, height: 52, borderRadius: 12, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.paper, alignItems: 'center', justifyContent: 'center' },
  boxFilled: { borderColor: theme.colors.onSurfaceTertiary },
  boxActive: { borderColor: theme.colors.brand, borderWidth: 2 },
  boxError: { borderColor: theme.colors.error },
  digit: { fontSize: 22, fontFamily: 'InterBold', color: theme.colors.onSurface },
  hiddenInput: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.011, color: 'transparent' },
  error: { color: theme.colors.error, marginTop: theme.spacing.md, textAlign: 'center', fontSize: 13 },
  info: { color: theme.colors.onSurfaceSecondary, marginTop: theme.spacing.md, textAlign: 'center', fontSize: 13 },
  btn: { alignSelf: 'stretch', backgroundColor: theme.colors.brand, paddingVertical: theme.spacing.md, borderRadius: theme.radius.md, alignItems: 'center', justifyContent: 'center', marginTop: theme.spacing.lg, minHeight: 46 },
  btnOff: { opacity: 0.45 },
  btnText: { color: theme.colors.onBrandPrimary, fontFamily: 'InterBold', fontSize: 14 },
  row: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: theme.spacing.md, flexWrap: 'wrap' },
  rowLead: { color: theme.colors.onSurfaceSecondary, fontSize: 13 },
  link: { color: theme.colors.brandSecondary, fontFamily: 'InterBold', fontSize: 13 },
  linkOff: { color: theme.colors.onSurfaceTertiary, fontFamily: 'InterSemiBold' },
  hint: { color: theme.colors.onSurfaceTertiary, fontSize: 11.5, textAlign: 'center', marginTop: 6, lineHeight: 16 },
  changeEmail: { marginTop: theme.spacing.md },
  changeEmailText: { color: theme.colors.onSurfaceSecondary, fontSize: 12.5, textDecorationLine: 'underline', fontFamily: 'Inter' },
});
