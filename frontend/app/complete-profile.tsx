/**
 * 12 Dec 2026 (Callistus): "A few more details" right after the account is
 * confirmed (email code or Google sign-in), so every profile has phone, date
 * of birth and gender from the start. Only the missing fields are shown.
 * Saves through PATCH /api/profile/me (the same route Edit profile uses).
 */
import React, { useMemo, useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet, ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, API_BASE } from '@/src/auth';
import { theme } from '@/src/theme';
import { setUnder18 } from '@/src/under18';
import { SosPill112, useLightStatusBar } from '@/src/ui/kit';
import { PhoneNumberInput } from '@/src/ui/PhoneNumberInput';
import { fullPhoneProblem, splitPhone, toE164 } from '@/src/phoneCountry';
import {
  GENDER_OPTIONS, Gender, missingProfileFields, phoneLooksValid, formatDobInput, dobToIso, ageOn, dobProblem, UNDER_18_DOB_MSG,
} from '@/src/profileCompletion';

export default function CompleteProfile() {
  useLightStatusBar();
  const router = useRouter();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const { user, token, refreshUser, logout } = useAuth();
  // Decide once which fields to show, so a field doesn't vanish while typing.
  const missing = useMemo(() => missingProfileFields(user), [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [phone, setPhone] = useState(user?.phone || '');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState<Gender | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [askClose, setAskClose] = useState(false); // "I'm under 18" was pressed: say what happens first

  const askPhone = missing.includes('phone');
  const askDob = missing.includes('dob');
  const askGender = missing.includes('gender');

  const dobIso = dobToIso(dob);
  const dobProb = dob.replace(/\D/g, '').length >= 8 ? dobProblem(dob) : null;
  const dobHint = dobProb === UNDER_18_DOB_MSG
    ? "The date you entered shows you're under 18. If it is wrong, please correct it. If it is right, press \"I'm under 18\" below."
    : dobProb;

  const phoneMsg = askPhone ? fullPhoneProblem(phone) : null;
  const phoneTyped = phone.replace(/\D/g, '').length > (splitPhone(phone).country.dial.length + 3);
  const ready = (!askPhone || !phoneMsg)
    && (!askDob || (!!dobIso && ageOn(dobIso) >= 18))
    && (!askGender || !!gender);

  const goNext = () => {
    const target = typeof next === 'string' && next.startsWith('/') ? next : '/(tabs)/home';
    router.replace(target as any);
  };

  const onSave = async () => {
    if (!ready || saving || !token) return;
    setSaving(true);
    setError(null);
    try {
      const body: Record<string, string> = {};
      if (askPhone) body.phone = toE164(phone);
      if (askDob && dobIso) body.dob = dobIso;
      if (askGender && gender) body.gender = gender;
      const r = await fetch(`${API_BASE}/api/profile/me`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(typeof err?.detail === 'string' ? err.detail : 'Could not save. Please try again.');
      }
      await refreshUser();
      goNext();
    } catch (e: any) {
      setError(e?.message || 'Could not save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const firstName = (user?.name || '').trim().split(/\s+/)[0];

  return (
    <SafeAreaView style={styles.safe} testID="complete-profile-screen">
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.topRow}>
            <View />
            <SosPill112 testID="complete-profile-sos" />
          </View>

          <View style={styles.middle}>
            <View style={styles.card}>
              <View style={styles.iconWrap}>
                <Ionicons name="person-outline" size={24} color={theme.colors.brand} />
              </View>
              <Text style={styles.heading}>{firstName ? `Welcome, ${firstName}` : 'Welcome to DHARA'}</Text>
              <Text style={styles.sub}>A few more details to finish your profile. They help DHARA keep you safe and give answers that fit you.</Text>

              {askPhone && (
                <>
                  <Text style={styles.label}>Phone number</Text>
                  <PhoneNumberInput testID="complete-profile-phone" boxStyle={styles.input} value={phone} onChangeText={setPhone} hasError={!!phoneMsg && phoneTyped} />
                  <Text style={[styles.hint, !!phoneMsg && phoneTyped && styles.hintError]}>{phoneMsg && phoneTyped ? phoneMsg : 'Your trusted circle uses this to find you.'}</Text>
                </>
              )}

              {askDob && (
                <>
                  <Text style={styles.label}>Date of birth</Text>
                  <TextInput
                    testID="complete-profile-dob"
                    style={[styles.input, !!dobHint && styles.inputError]}
                    value={dob}
                    onChangeText={(v) => setDob(formatDobInput(v))}
                    placeholder="DD/MM/YYYY"
                    placeholderTextColor={theme.colors.onSurfaceTertiary}
                    keyboardType="number-pad"
                    maxLength={10}
                    accessibilityLabel="Date of birth, day month year"
                  />
                  <Text style={[styles.hint, !!dobHint && styles.hintError]}>{dobHint || 'Accounts need you to be 18 or older.'}</Text>
                </>
              )}

              {askGender && (
                <>
                  <Text style={styles.label}>Gender</Text>
                  <View style={styles.chips}>
                    {GENDER_OPTIONS.map((o) => {
                      const on = gender === o.value;
                      return (
                        <Pressable
                          key={o.value}
                          testID={`complete-profile-gender-${o.value}`}
                          onPress={() => setGender(o.value)}
                          style={[styles.chip, on && styles.chipOn]}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: on }}
                        >
                          <Text style={[styles.chipText, on && styles.chipTextOn]}>{o.label}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              )}

              {error ? <Text style={styles.error} testID="complete-profile-error">{error}</Text> : null}

              <Pressable
                testID="complete-profile-save"
                onPress={onSave}
                disabled={!ready || saving}
                style={[styles.btn, (!ready || saving) && styles.btnOff]}
              >
                {saving ? <ActivityIndicator color={theme.colors.onBrandPrimary} /> : <Text style={styles.btnText}>Save and continue</Text>}
              </Pressable>
              <Text style={styles.privacy}>You can change these later in Me &gt; Edit profile.</Text>

              {askDob && (!askClose ? (
                <Pressable testID="complete-profile-under18" onPress={() => setAskClose(true)} style={styles.under18Btn} accessibilityRole="button">
                  <Text style={styles.under18Text}>I'm under 18</Text>
                  <Text style={styles.under18Sub}>See what you can use without an account</Text>
                </Pressable>
              ) : (
                <View testID="complete-profile-under18-confirm" style={styles.under18Box}>
                  <Text style={styles.under18Body}>Accounts are for people aged 18 or older. We will close this account and erase its details. Emergency numbers and rights information stay open to you.</Text>
                  {/* app/_layout.tsx then opens the under-18 page, which closes the account on the server (and tries
                      again if the phone is offline). No second navigation here, or that page would open twice. */}
                  <Pressable testID="complete-profile-under18-yes" onPress={() => { void setUnder18(true); }} style={styles.btn} accessibilityRole="button">
                    <Text style={styles.btnText}>Close my account</Text>
                  </Pressable>
                  <Pressable testID="complete-profile-under18-no" onPress={() => setAskClose(false)} style={styles.signOut} hitSlop={8} accessibilityRole="button">
                    <Text style={styles.signOutText}>Go back, I'm 18 or older</Text>
                  </Pressable>
                </View>
              ))}

              <Pressable testID="complete-profile-sign-out" onPress={() => { void logout().then(() => router.replace('/login')); }} style={styles.signOut} hitSlop={8}>
                <Text style={styles.signOutText}>Not you? Sign out</Text>
              </Pressable>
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
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  middle: { flex: 1, justifyContent: 'center', paddingBottom: 44 },
  card: { backgroundColor: theme.colors.surface, borderRadius: 22, paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.xl },
  iconWrap: { alignSelf: 'center', width: 52, height: 52, borderRadius: 26, backgroundColor: theme.colors.surfaceSecondary, alignItems: 'center', justifyContent: 'center', marginBottom: theme.spacing.md },
  heading: { fontFamily: theme.fonts.display, fontSize: 20, color: theme.colors.onSurface, fontWeight: '700', textAlign: 'center' },
  sub: { color: theme.colors.onSurfaceSecondary, marginTop: 6, fontSize: 13, lineHeight: 19, textAlign: 'center', fontFamily: 'Inter' },
  label: { color: theme.colors.onSurfaceSecondary, marginTop: theme.spacing.md, marginBottom: 6, fontSize: 12, fontFamily: 'InterSemiBold' },
  input: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md, paddingHorizontal: theme.spacing.md, paddingVertical: 10, minHeight: 44, fontFamily: 'Inter', fontSize: 14, color: theme.colors.onSurface, backgroundColor: theme.colors.paper },
  inputError: { borderColor: theme.colors.error },
  hint: { color: theme.colors.onSurfaceTertiary, fontSize: 11.5, marginTop: 4, fontFamily: 'Inter' },
  hintError: { color: theme.colors.error },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.paper },
  chipOn: { backgroundColor: theme.colors.brand, borderColor: theme.colors.brand },
  chipText: { fontSize: 13, color: theme.colors.onSurface, fontFamily: 'Inter' },
  chipTextOn: { color: theme.colors.onBrandPrimary, fontFamily: 'InterSemiBold' },
  error: { color: theme.colors.error, marginTop: theme.spacing.md, textAlign: 'center', fontSize: 13 },
  btn: { backgroundColor: theme.colors.brand, paddingVertical: theme.spacing.md, borderRadius: theme.radius.md, alignItems: 'center', justifyContent: 'center', marginTop: theme.spacing.lg, minHeight: 46 },
  btnOff: { opacity: 0.45 },
  btnText: { color: theme.colors.onBrandPrimary, fontFamily: 'InterBold', fontSize: 14 },
  privacy: { color: theme.colors.onSurfaceTertiary, fontSize: 11.5, textAlign: 'center', marginTop: 8, lineHeight: 16 },
  under18Btn: { marginTop: theme.spacing.md, borderWidth: 1, borderColor: theme.colors.brand, borderRadius: theme.radius.md, paddingVertical: 10, paddingHorizontal: 12, alignItems: 'center' },
  under18Text: { color: theme.colors.brand, fontSize: 14, fontFamily: 'InterSemiBold' },
  under18Sub: { color: theme.colors.onSurfaceSecondary, fontSize: 11.5, marginTop: 2, textAlign: 'center', fontFamily: 'Inter' },
  under18Box: { marginTop: theme.spacing.md, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md, padding: 12 },
  under18Body: { color: theme.colors.onSurface, fontSize: 13, lineHeight: 19, fontFamily: 'Inter' },
  signOut: { alignSelf: 'center', marginTop: theme.spacing.md },
  signOutText: { color: theme.colors.onSurfaceSecondary, fontSize: 12.5, textDecorationLine: 'underline', fontFamily: 'Inter' },
});
