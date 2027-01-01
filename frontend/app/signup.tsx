import { useEffect, useRef, useState } from 'react';
import { useLightStatusBar } from '@/src/ui/kit';
import { View, Text, TextInput, Pressable, StyleSheet, ActivityIndicator, Modal, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { useRouter, Link, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, API_BASE } from '@/src/auth';
import { theme } from '@/src/theme';
import { SosPill112 } from '@/src/ui/kit';
import { passwordMeetsRule, PASSWORD_RULE_MSG } from '@/src/passwordRule';
import { PasswordLabelWithRules } from '@/src/components/PasswordLabelWithRules';
import { EMAIL_CODE_REQUIRED } from '@/src/emailCodePending';
import { normalizeReferral, getSavedReferral, clearSavedReferral } from '@/src/referral';
import { PhoneNumberInput } from '@/src/ui/PhoneNumberInput';
import { fullPhoneProblem, toE164 } from '@/src/phoneCountry';
import { setUnder18 } from '@/src/under18';
import { GENDER_OPTIONS, Gender, formatDobInput, dobToIso, dobProblem, UNDER_18_DOB_MSG } from '@/src/profileCompletion';

export default function Signup() {
  useLightStatusBar(); // redesign v3: white status-bar icons over the dark header
  const { register } = useAuth();
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState<Gender | null>(null);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [terms, setTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showTerms, setShowTerms] = useState(false);
  const [termsText, setTermsText] = useState('');
  const [termsVersion, setTermsVersion] = useState('1.0');
  // W1-J02: a second tap before the first request returns must not send a
  // second registration (state updates are async, so `disabled` is too late).
  const submitting = useRef(false);
  // Referral (Dec 2026): someone's Dhara ID, from an invite link or typed.
  const params = useLocalSearchParams<{ ref?: string }>();
  const [referral, setReferral] = useState('');
  useEffect(() => {
    const fromLink = normalizeReferral(typeof params.ref === 'string' ? params.ref : null);
    if (fromLink) { setReferral(fromLink); return; }
    getSavedReferral().then((c) => { if (c) setReferral((cur) => cur || c); });
  }, [params.ref]);

  useEffect(() => {
    fetch(`${API_BASE}/api/legal/terms`).then(r => r.json()).then(d => {
      setTermsText(d.text);
      setTermsVersion(d.version);
    }).catch(() => {});
  }, []);

  const liveDobMsg = dob.replace(/\D/g, '').length >= 8 ? dobProblem(dob) : null;

  const onSubmit = async () => {
    if (submitting.current) return;
    setError(null);
    if (!name.trim()) { setError('Please enter your name'); return; }
    if (!gender) { setError('Please choose your gender'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError('Please enter a valid email address'); return; }
    // 17 Dec 2026: +91 is filled in; the country code can be changed.
    const phoneMsg = fullPhoneProblem(phone);
    if (phoneMsg) { setError(phoneMsg); return; }
    const phoneFull = toE164(phone);
    // 12 Dec (Callistus): date of birth + gender asked here too.
    const dobMsg = dobProblem(dob);
    if (dobMsg) { setError(dobMsg); return; }
    const dobIso = dobToIso(dob) as string;
    if (!passwordMeetsRule(password)) { setError(PASSWORD_RULE_MSG); return; }
    if (!terms) { setError('You must accept the Terms & Conditions to continue'); return; }
    const refCode = referral.trim() ? normalizeReferral(referral) : null;
    if (referral.trim() && !refCode) { setError('That Dhara ID does not look right. It looks like DH-7K4M-92QX, or leave it empty.'); return; }
    submitting.current = true;
    setLoading(true);
    try {
      await register(email.trim(), password, name.trim(), phoneFull, true, termsVersion, { dob: dobIso, gender, ...(refCode ? { referral_code: refCode } : {}) });
      void clearSavedReferral();
      router.replace('/state?onboarding=1');
    } catch (e: any) {
      // 12 Dec: new accounts confirm their email with a 6-digit code first.
      if (e?.code === EMAIL_CODE_REQUIRED) {
        router.push({ pathname: '/verify-email', params: { next: 'onboarding' } } as any);
        return;
      }
      setError(e?.message || 'Registration failed');
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} testID="signup-screen">
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
        {/* 27 Nov: SOS 112 at the top, like every other screen (was the floating SOS). */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          {/* 27 Nov: a way back at the top (there was only a link at the bottom). */}
          <Pressable testID="signup-back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/login'))} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 }} accessibilityRole="button" accessibilityLabel="Go back">
            <Ionicons name="chevron-back" size={20} color={theme.colors.onBrandPrimary} />
            <Text style={{ color: theme.colors.onBrandPrimary, fontSize: 12, fontFamily: 'InterSemiBold' }}>Back to sign in</Text>
          </Pressable>
          <SosPill112 testID="signup-sos" />
        </View>
        <Text style={styles.brand}>DHARA</Text>
          <Text style={styles.tag}>Empowerment through knowledge</Text>

          <View style={styles.card}>
            <Text style={styles.heading}>Create your account</Text>
            <Text style={styles.sub}>No fear, just facts.</Text>

            <Text style={styles.label}>Full name</Text>
            <TextInput testID="signup-name-input" style={styles.input} value={name} onChangeText={setName} placeholder="Your name" placeholderTextColor={theme.colors.onSurfaceTertiary} />

            {/* 30 Dec 2026 (Callistus): near the top, so it is seen at once. */}
            <Text style={styles.label}>Gender</Text>
            <View style={styles.chips}>
              {GENDER_OPTIONS.map((o) => {
                const on = gender === o.value;
                return (
                  <Pressable
                    key={o.value}
                    testID={`signup-gender-${o.value}`}
                    style={[styles.chip, on && styles.chipOn]}
                    onPress={() => setGender(o.value)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[styles.chipText, on && styles.chipTextOn]}>{o.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.label}>Email</Text>
            <TextInput testID="signup-email-input" style={styles.input} value={email} onChangeText={setEmail} placeholder="you@example.com" placeholderTextColor={theme.colors.onSurfaceTertiary} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" />

            <Text style={styles.label}>Phone number</Text>
            <PhoneNumberInput testID="signup-phone-input" boxStyle={styles.input} value={phone} onChangeText={setPhone} />

            <Text style={styles.label}>Date of birth</Text>
            <TextInput
              testID="signup-dob-input"
              style={styles.input}
              value={dob}
              onChangeText={(t) => setDob(formatDobInput(t))}
              placeholder="DD/MM/YYYY"
              placeholderTextColor={theme.colors.onSurfaceTertiary}
              keyboardType="number-pad"
              maxLength={10}
              accessibilityLabel="Date of birth, day month year"
            />
            {/* 14 Dec 2026: say what is wrong as soon as the full date is typed. */}
            {liveDobMsg && <Text testID="signup-dob-hint" style={styles.dobHint}>{liveDobMsg}</Text>}
            {dob.replace(/\D/g, '').length === 8 && !liveDobMsg && (
              <Text testID="signup-dob-ok" style={[styles.dobHint, { color: '#087951' }]}>✓ Age confirmed 18+</Text>
            )}
            {/* 14 Dec 2026 (Callistus): someone who picked "18 or older" but is
                under 18 gets a way forward right here. No under-18 account with a
                guardian exists yet, so this opens the Under 18 page. */}
            {liveDobMsg === UNDER_18_DOB_MSG && (
              <Pressable
                testID="signup-under18-button"
                onPress={() => { void setUnder18(true); router.replace('/under-18' as any); }}
                style={styles.under18Btn}
                accessibilityRole="button"
                accessibilityLabel="I'm under 18. See what you can use"
              >
                <Text style={styles.under18BtnText}>I'm under 18</Text>
                <Text style={styles.under18BtnSub}>See what you can use without an account</Text>
              </Pressable>
            )}

            <Text style={styles.label}>Invited by someone? <Text style={styles.optional}>(optional)</Text></Text>
            <TextInput
              testID="signup-referral-input"
              style={styles.input}
              value={referral}
              onChangeText={setReferral}
              onBlur={() => { const n = normalizeReferral(referral); if (n) setReferral(n); }}
              placeholder="Their Dhara ID, e.g. DH-7K4M-92QX"
              placeholderTextColor={theme.colors.onSurfaceTertiary}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={16}
            />

            <PasswordLabelWithRules label="Password" password={password} labelStyle={styles.label} />
            <View style={styles.pwWrap}>
              <TextInput
                testID="signup-password-input"
                style={styles.pwInput}
                value={password}
                onChangeText={setPassword}
                placeholderTextColor={theme.colors.onSurfaceTertiary}
                secureTextEntry={!showPassword}
              />
              <Pressable
                testID="toggle-signup-password"
                onPress={() => setShowPassword(v => !v)}
                hitSlop={8}
                style={styles.eyeBtn}
              >
                <Ionicons
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={20}
                  color={theme.colors.onSurfaceTertiary}
                />
              </Pressable>
            </View>

            <Pressable testID="terms-checkbox" style={styles.termsRow} onPress={() => setTerms(t => !t)}>
              <View style={[styles.checkbox, terms && styles.checkboxOn]}>
                {terms && <Ionicons name="checkmark" size={16} color={theme.colors.onBrandPrimary} />}
              </View>
              <Text style={styles.termsText}>
                I have read, understood, and accept the{' '}
                <Text testID="open-terms-link" style={styles.termsLink} onPress={(e) => { e.stopPropagation?.(); setShowTerms(true); }}>Terms & Conditions</Text>
                {' '}including the legal disclaimer and data collection notice. I understand Dhara is NOT a lawyer and provides legal information only.
              </Text>
            </Pressable>

            {error && <Text style={styles.error} testID="signup-error">{error}</Text>}

            <Pressable testID="signup-submit-button" style={[styles.btn, loading && { opacity: 0.6 }]} disabled={loading} onPress={onSubmit}>
              {loading ? <ActivityIndicator color={theme.colors.onBrandPrimary} /> : <Text style={styles.btnText}>Create account</Text>}
            </Pressable>

            <View style={styles.row}>
              <Text style={styles.rowLead}>Already registered? </Text>
              <Link href="/login" asChild>
                <Pressable testID="go-to-login" accessibilityRole="link" style={{ minHeight: 44, justifyContent: "center" }}><Text style={[styles.link, styles.linkUnderline]}>Sign in</Text></Pressable>
              </Link>
            </View>
          </View>
          <Text testID="signup-copyright" style={styles.copyright}>© {new Date().getFullYear()} Calviltech Digital Solutions Pvt Ltd</Text>
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={showTerms} animationType="slide" onRequestClose={() => setShowTerms(false)} testID="terms-modal">
        <SafeAreaView style={styles.termsSafe} edges={['top', 'bottom']}>
          <View style={styles.termsHeader}>
            <Text style={styles.termsHeaderTitle}>Terms & Conditions</Text>
            <Pressable testID="close-terms" onPress={() => setShowTerms(false)} hitSlop={10}>
              <Ionicons name="close" size={28} color={theme.colors.onBrandPrimary} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: theme.spacing.lg }}>
            <Text style={styles.termsBody}>{termsText}</Text>
          </ScrollView>
          <View style={styles.termsFooter}>
            <Pressable testID="accept-terms-in-modal" style={styles.btn} onPress={() => { setTerms(true); setShowTerms(false); }}>
              <Text style={styles.btnText}>I Agree & Continue</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.brand },
  // 11 Dec (Callistus): compact, starts at the top, less empty space.
  scroll: { flexGrow: 1, paddingHorizontal: theme.spacing.lg, paddingTop: theme.spacing.sm, paddingBottom: theme.spacing.lg },
  brand: { fontFamily: theme.fonts.brand, letterSpacing: 1.2, fontSize: 22, color: theme.colors.onBrandPrimary, textAlign: 'center', marginTop: 2 },
  tag: { color: theme.colors.headerTagline, textAlign: 'center', marginTop: 2, fontFamily: 'Inter', fontSize: 11 },
  card: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.lg, marginTop: theme.spacing.md },
  heading: { fontFamily: theme.fonts.display, fontSize: 18, color: theme.colors.onSurface, fontWeight: '700' },
  sub: { color: theme.colors.onSurfaceSecondary, marginTop: 2, fontSize: 12 },
  label: { color: theme.colors.onSurfaceSecondary, marginTop: theme.spacing.md, marginBottom: 6, fontSize: 12, fontFamily: 'InterSemiBold'},
  under18Btn: { marginTop: 10, borderWidth: 1, borderColor: theme.colors.primary, borderRadius: theme.radius.md, paddingVertical: 10, paddingHorizontal: 12, alignItems: 'center' },
  under18BtnText: { color: theme.colors.primary, fontSize: 14, fontFamily: 'InterSemiBold' },
  under18BtnSub: { color: theme.colors.onSurfaceSecondary, fontSize: 11.5, marginTop: 2, textAlign: 'center', fontFamily: 'Inter' },
  optional: { fontFamily: 'Inter', fontWeight: '400', color: theme.colors.onSurfaceTertiary },
  dobHint: { color: theme.colors.error, fontSize: 12, lineHeight: 17, marginTop: 6, fontFamily: 'Inter' },
  input: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md, paddingHorizontal: theme.spacing.md, paddingVertical: 10, minHeight: 44, fontFamily: 'Inter', fontSize: 14, color: theme.colors.onSurface, backgroundColor: theme.colors.paper },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.paper },
  chipOn: { backgroundColor: theme.colors.brand, borderColor: theme.colors.brand },
  chipText: { fontSize: 12.5, color: theme.colors.onSurface, fontFamily: 'Inter' },
  chipTextOn: { color: theme.colors.onBrandPrimary, fontFamily: 'InterSemiBold' },
  // overflow + minWidth 0 (below) keep the eye button inside the box on small phones.
  pwWrap: { flexDirection: 'row', alignItems: 'center', overflow: 'hidden', borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md, backgroundColor: theme.colors.paper },
  pwInput: { flex: 1, minWidth: 0, paddingHorizontal: theme.spacing.md, paddingVertical: 10, minHeight: 44, fontFamily: 'Inter', fontSize: 14, color: theme.colors.onSurface },
  eyeBtn: { paddingHorizontal: theme.spacing.md, paddingVertical: 10, justifyContent: 'center', alignItems: 'center' },
  termsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm, marginTop: theme.spacing.md, padding: 10, backgroundColor: theme.colors.surfaceSecondary, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.colors.border },
  checkbox: { width: 20, height: 20, borderRadius: 4, borderWidth: 2, borderColor: theme.colors.brand, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  checkboxOn: { backgroundColor: theme.colors.brand },
  termsText: { flex: 1, color: theme.colors.onSurface, fontFamily: 'Inter', fontSize: 11.5, lineHeight: 15 },
  termsLink: { color: theme.colors.brandSecondary, fontFamily: 'InterBold', textDecorationLine: 'underline' },
  btn: { backgroundColor: theme.colors.brand, paddingVertical: theme.spacing.md, borderRadius: theme.radius.md, alignItems: 'center', justifyContent: 'center', marginTop: theme.spacing.lg, minHeight: 46 },
  btnText: { color: theme.colors.onBrandPrimary, fontFamily: 'InterBold', fontSize: 14 },
  // 22 Nov: same as sign-in and reset: text and link on one line, link underlined.
  row: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: theme.spacing.xs },
  rowLead: { color: theme.colors.onSurfaceSecondary, fontSize: 13 },
  linkUnderline: { textDecorationLine: 'underline' },
  link: { color: theme.colors.brandSecondary, fontFamily: 'InterBold'},
  error: { color: theme.colors.error, marginTop: theme.spacing.md },
  copyright: { textAlign: 'center', color: '#64788A', marginTop: theme.spacing.md, fontFamily: 'Inter', fontSize: 12, letterSpacing: 0.5 },
  termsSafe: { flex: 1, backgroundColor: theme.colors.surface },
  termsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: theme.spacing.lg, backgroundColor: theme.colors.brand },
  termsHeaderTitle: { color: theme.colors.onBrandPrimary, fontFamily: theme.fonts.display, fontSize: 17, fontWeight: '700' },
  termsBody: { color: theme.colors.onSurface, fontFamily: 'Inter', fontSize: 12, lineHeight: 18 },
  termsFooter: { padding: theme.spacing.lg, borderTopWidth: 1, borderTopColor: theme.colors.divider },
});
