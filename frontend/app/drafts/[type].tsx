import { useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, TextInput, ActivityIndicator, Platform } from 'react-native';
import { crossAlert } from '@/src/utils/crossAlert';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { useAuth, API_BASE } from '@/src/auth';
import { theme } from '@/src/theme';
import { draftByType } from '@/src/drafts';
import { handedOver } from '@/src/fir/complaintLetters';
import { addToHistory } from '@/src/draftHistory';
// NF-UI-REV-04 (Group E, DHARA UI Revision v2.2.1): presentation-only
// rollback flag + visible keyboard-focus ring. No API/routing/state changes.
import { UI_REVISION_V1 } from '@/src/designRevision';
import { focusRingStyle } from '@/src/a11yFocus';

import { shouldDispatch } from '@/src/outbound';
import { letterHtml, pdfFileName } from '@/src/letterHtml';
import { saveHtmlAsPdf, shareLetter } from '@/src/letterPdf';
import { LetterPaper } from '@/src/ui/LetterPaper';
import { DraftBadge } from '@/src/ui/DraftBadge';
import { HowToSend } from '@/src/ui/HowToSend';

// Batch FREE-V1-001: Pro upgrade / Stripe / Razorpay payment UI gated off for v1.
const PRO_UPGRADE_ENABLED = process.env.EXPO_PUBLIC_PRO_UPGRADE_ENABLED === 'true';

// Send only works where sharing is switched on; a button that does nothing is left out.
const CAN_SHARE = shouldDispatch('external_share');

export default function DraftForm() {
  const { type, prefill } = useLocalSearchParams<{ type: string; prefill?: string }>();
  const router = useRouter();
  const { token, user, refreshUser } = useAuth();
  const spec = useMemo(() => draftByType(String(type)), [type]);
  const [typed, setTyped] = useState<Record<string, string>>(() => {
    if (!prefill) return handedOver(String(type));
    try {
      const parsed = JSON.parse(String(prefill));
      return typeof parsed === 'object' && parsed ? parsed : {};
    } catch { return {}; }
  });
  // The name and number are already in the profile, so nobody types them again.
  // Anything typed or scanned wins, also when a box is cleared.
  const values = useMemo<Record<string, string>>(() => ({
    ...(user && !user.is_guest && user.name && { sender_name: user.name }),
    ...(user && !user.is_guest && user.phone && { sender_phone: user.phone }),
    ...typed,
  }), [user, typed]);
  const [generated, setGenerated] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showMissing, setShowMissing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [savingPdf, setSavingPdf] = useState(false);
  const hasPrefill = !!prefill;
  const [fromComplaint] = useState(() => !prefill && Object.keys(handedOver(String(type))).length > 0);

  if (!spec) {
    return (
      <SafeAreaView style={styles.safe} edges={[]}>
        <Text style={styles.missing}>That notice type is not available.</Text>
      </SafeAreaView>
    );
  }

  const empty = (k: string) => !(values[k] || '').trim();
  // Asked for before the letter is made. Without them it says nothing (QA report, 29 Dec 2026).
  const missing = spec.fields.filter((f) => spec.required?.includes(f.key) && empty(f.key));
  // Not needed to make it, but still a blank line on paper. "(if any)" boxes may stay empty.
  const blanks = spec.fields.filter((f) => empty(f.key) && !/\((if|only if|write NIL)/i.test(f.label));

  const dateCheck = spec.dateCheck?.(values) || null;
  const set = (k: string, v: string) => setTyped((p) => ({ ...p, [k]: v }));

  const onGenerate = async () => {
    if (missing.length) { setShowMissing(true); return; }
    if (!token) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/drafts/consume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ draft_type: spec.type }),
      });
      if (res.status === 402) {
        const body = await res.json();
        const msg = body?.detail?.message || 'Upgrade to Pro for unlimited notices.';
        if (!PRO_UPGRADE_ENABLED) {
          crossAlert('Free notice used', 'You have used your free notice for now. More free notices become available with your plan.', [{ text: 'OK' }]);
          return;
        }
        if (Platform.OS === 'web') {
          if (typeof window !== 'undefined' && window.confirm(`${msg}\n\nOpen upgrade?`)) {
            router.push('/upgrade');
          }
        } else {
          crossAlert('Free notice used', msg, [
            { text: 'Not now', style: 'cancel' },
            { text: 'See Pro', onPress: () => router.push('/upgrade') },
          ]);
        }
        return;
      }
      if (!res.ok) throw new Error('failed');
      const text = spec.build(values);
      setGenerated(text);
      // Save to on-device history so the user can reopen, edit or resend this
      // exact notice later without spending another draft from the quota.
      if (!spec.keepOffDevice) addToHistory({ type: spec.type, title: spec.title, text, lang: 'en' }).catch(() => {});
      refreshUser().catch(() => {});
    } catch {
      crossAlert('Could not create the notice', 'Please check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const onCopy = async () => {
    if (!generated) return;
    await Clipboard.setStringAsync(generated);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const onSavePdf = async () => {
    if (!generated) return;
    setSavingPdf(true);
    try {
      const name = spec.keepOffDevice ? 'Application' : spec.title;
      await saveHtmlAsPdf(letterHtml(name, generated), pdfFileName(name));
    } catch {
      crossAlert('Could not make the PDF', spec.keepOffDevice
        ? 'Please try again, or use Copy. Do not leave this page yet: the letter is not kept in the app.'
        : 'Your notice is safe in Notice history. Please try again, or use Copy.');
    } finally {
      setSavingPdf(false);
    }
  };

  const onShare = async () => {
    if (!generated) return;
    try {
      await shareLetter(spec.keepOffDevice ? 'Application' : spec.title, generated);
    } catch {}
  };

  return (
    <SafeAreaView style={styles.safe} edges={[]} testID="draft-form-screen">
      <View style={styles.header}>
        <Pressable
          testID="draft-back"
          onPress={() => router.back()}
          hitSlop={12}
          style={(s) => [focusRingStyle(s)]}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={26} color={theme.colors.navy} />
        </Pressable>
        <Text style={styles.h1} numberOfLines={2}>{spec.title}</Text>
        <View style={{ width: 26 }} />
      </View>

      {generated ? (
        <>
          <ScrollView contentContainerStyle={styles.scroll}>
            <View style={styles.deadlineCard}>
              <Ionicons name="time-outline" size={16} color={theme.colors.error} />
              <Text style={styles.deadlineText}>{dateCheck?.text || spec.deadline}</Text>
            </View>
            {/* Mandatory legal disclosure above every generated notice */}
            <View style={styles.legalDisclaimer} testID="draft-legal-disclaimer">
              <Ionicons name="information-circle-outline" size={16} color={theme.colors.onSurfaceSecondary} />
              <Text style={styles.legalDisclaimerText}>
                This is only a draft to help you write. It is not a filed complaint, and DHARA does not send it to anyone.{' '}
                Check every detail, then sign it and file or send it yourself.{' '}
                DHARA is not your lawyer. If you can, show it to a lawyer or free legal aid (15100) first.
              </Text>
            </View>
            {spec.keepOffDevice && (
              <View style={styles.prefillBanner} testID="draft-private-note">
                <Ionicons name="lock-closed-outline" size={16} color={theme.colors.brand} />
                <Text style={styles.prefillBannerText}>
                  Could someone else open this phone? This letter is not kept in the app. A PDF you save stays on the phone, so delete it after printing.
                </Text>
              </View>
            )}
            {blanks.length > 0 && (
              <View style={styles.deadlineCard} testID="draft-not-finished">
                <Ionicons name="alert-circle-outline" size={16} color={theme.colors.error} />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.deadlineText}>Not finished yet. Fill these in before you send it:</Text>
                  {blanks.map((f) => <Text key={f.key} style={styles.blankItem}>{f.label}</Text>)}
                  <Pressable testID="draft-fill-blanks" onPress={() => setGenerated(null)} style={(s) => [styles.fillBtn, focusRingStyle(s)]} accessibilityRole="button">
                    <Text style={styles.fillBtnText}>Go back and fill them in</Text>
                  </Pressable>
                </View>
              </View>
            )}
            <View testID="draft-output">
              <DraftBadge />
              <LetterPaper text={generated} />
            </View>
            <HowToSend steps={spec.howToSend} />
          </ScrollView>
          <View style={styles.actionBar}>
            <Pressable
              testID="draft-copy"
              style={(s) => [styles.secondaryBtn, focusRingStyle(s)]}
              onPress={onCopy}
              accessibilityRole="button"
              accessibilityLabel={copied ? 'Copied to clipboard' : 'Copy notice text'}
            >
              <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={18} color={theme.colors.brand} />
              <Text style={styles.secondaryBtnText}>{copied ? 'Copied' : 'Copy'}</Text>
            </Pressable>
            <Pressable
              testID="draft-pdf"
              style={(s) => [styles.primaryBtn, savingPdf && { opacity: 0.6 }, focusRingStyle(s)]}
              onPress={onSavePdf}
              disabled={savingPdf}
              accessibilityRole="button"
              accessibilityLabel="Save as PDF or print"
              accessibilityState={{ disabled: savingPdf, busy: savingPdf }}
            >
              <Ionicons name="download-outline" size={18} color={theme.colors.onBrandSecondary} />
              <Text style={styles.primaryBtnText}>Save PDF</Text>
            </Pressable>
            {CAN_SHARE && <Pressable
              testID="draft-share"
              style={(s) => [styles.primaryBtn, focusRingStyle(s)]}
              onPress={onShare}
              accessibilityRole="button"
              accessibilityLabel="Send notice"
            >
              <Ionicons name="share-social-outline" size={18} color={theme.colors.onBrandSecondary} />
              <Text style={styles.primaryBtnText}>Send</Text>
            </Pressable>}
          </View>
        </>
      ) : (
        <>
          <KeyboardAwareScrollView
        // Android: the app's root already stops above the keyboard (keyboardPad.ts).
        enabled={Platform.OS !== 'android'} contentContainerStyle={styles.scroll} bottomOffset={24}>
            <View style={styles.deadlineCard}>
              <Ionicons name="time-outline" size={16} color={theme.colors.error} />
              <Text style={styles.deadlineText}>{spec.deadline}</Text>
            </View>
            {dateCheck && (
              <View style={styles.deadlineCard} testID="draft-date-check" accessibilityRole="alert">
                <Ionicons name="calendar-outline" size={16} color={theme.colors.error} />
                <Text style={styles.deadlineText}>{dateCheck.text}</Text>
              </View>
            )}
            {/* Pre-generation legal disclosure */}
            <View style={styles.legalDisclaimer}>
              <Ionicons name="information-circle-outline" size={16} color={theme.colors.onSurfaceSecondary} />
              <Text style={styles.legalDisclaimerText}>
                This is only a draft to help you write. It is not a filed complaint, and DHARA does not send it to anyone.{' '}
                Check every detail, then sign it and file or send it yourself.{' '}
                DHARA is not your lawyer. If you can, show it to a lawyer or free legal aid (15100) first.
              </Text>
            </View>
            {spec.keepOffDevice && (
              <View style={styles.prefillBanner} testID="draft-private-note">
                <Ionicons name="lock-closed-outline" size={16} color={theme.colors.brand} />
                <Text style={styles.prefillBannerText}>
                  Could someone else open this phone? This letter is not kept in the app. A PDF you save stays on the phone, so delete it after printing.
                </Text>
              </View>
            )}
            {fromComplaint && (
              <View style={styles.prefillBanner} testID="draft-from-complaint">
                <Ionicons name="checkmark-circle-outline" size={16} color={theme.colors.brand} />
                <Text style={styles.prefillBannerText}>
                  We filled in what you already told us. Check it, and add what is missing.
                </Text>
              </View>
            )}
            {hasPrefill && (
              <View style={styles.prefillBanner} testID="draft-prefill-banner">
                <Ionicons name="scan-outline" size={16} color={theme.colors.brand} />
                <Text style={styles.prefillBannerText}>
                  Some fields were filled in from your scanned document — please check each one before writing the letter.
                </Text>
              </View>
            )}
            {spec.fields.map((f) => (
              <View key={f.key} style={styles.fieldWrap}>
                <Text style={styles.label}>{f.label}</Text>
                <TextInput
                  testID={`field-${f.key}`}
                  value={values[f.key] || ''}
                  onChangeText={(t) => set(f.key, t)}
                  placeholder={f.placeholder}
                  placeholderTextColor={UI_REVISION_V1 ? theme.colors.onSurfaceSecondary : theme.colors.onSurfaceTertiary}
                  keyboardType={f.keyboard === 'numeric' ? 'numeric' : 'default'}
                  multiline={!!f.multiline}
                  style={[styles.input, f.multiline && styles.inputMulti, showMissing && missing.includes(f) && styles.inputMissing]}
                  accessibilityLabel={f.label}
                />
                {showMissing && missing.includes(f) && <Text testID={`missing-${f.key}`} style={styles.missingText}>Please fill this in</Text>}
              </View>
            ))}
            <Text style={styles.hint}>
              If you leave another box empty, a blank line appears in the letter for you to fill by hand.
            </Text>
          </KeyboardAwareScrollView>
          {showMissing && missing.length > 0 && (
            <View style={styles.missingBar} testID="draft-missing" accessibilityRole="alert">
              <Ionicons name="alert-circle-outline" size={16} color={theme.colors.error} />
              <Text style={styles.deadlineText}>Fill in the boxes marked in red first. The letter needs them.</Text>
            </View>
          )}
          <View style={styles.actionBar}>
            <Pressable
              testID="draft-generate"
              style={(s) => [styles.primaryBtn, { flex: 1 }, busy && { opacity: 0.6 }, focusRingStyle(s)]}
              onPress={onGenerate}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Make my draft"
              accessibilityState={{ disabled: busy, busy }}
            >
              {busy ? (
                <ActivityIndicator color={theme.colors.onBrandSecondary} />
              ) : (
                <>
                  <Ionicons name="document-text-outline" size={18} color={theme.colors.onBrandSecondary} />
                  <Text style={styles.primaryBtnText}>Make my draft</Text>
                </>
              )}
            </Pressable>
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.surface },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.lg, paddingVertical: 12, backgroundColor: theme.colors.background, borderBottomWidth: 1, borderBottomColor: theme.colors.lines, gap: theme.spacing.md,
  },
  h1: { flex: 1, textAlign: 'center', fontFamily: theme.fonts.display, fontSize: 15, color: theme.colors.ink, fontWeight: '700' },
  scroll: { padding: theme.spacing.lg, gap: theme.spacing.md, paddingBottom: theme.spacing.xxl },
  deadlineCard: {
    flexDirection: 'row', gap: theme.spacing.sm, alignItems: 'flex-start',
    backgroundColor: '#FFF0F0', borderRadius: theme.radius.md, padding: theme.spacing.md,
  },
  deadlineText: { flex: 1, color: '#690F16', fontSize: 12, lineHeight: 16, fontFamily: 'InterSemiBold'},
  fieldWrap: { gap: 6 },
  label: { color: theme.colors.onSurfaceSecondary, fontSize: 12, fontFamily: 'InterSemiBold'},
  input: {
    backgroundColor: theme.colors.surfaceSecondary, borderRadius: theme.radius.md,
    borderWidth: 1, borderColor: theme.colors.border, paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.md, color: theme.colors.onSurface, fontFamily: 'Inter', fontSize: 13, minHeight: 48,
  },
  inputMulti: { minHeight: 76, textAlignVertical: 'top' },
  inputMissing: { borderColor: theme.colors.error, borderWidth: 1.5 },
  missingText: { color: theme.colors.error, fontSize: 12, fontFamily: 'InterSemiBold' },
  missingBar: { flexDirection: 'row', gap: theme.spacing.sm, alignItems: 'center', backgroundColor: '#FFF0F0', paddingHorizontal: theme.spacing.lg, paddingVertical: 12 },
  blankItem: { color: '#690F16', fontSize: 12, lineHeight: 17, fontFamily: 'Inter' },
  fillBtn: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  fillBtnText: { color: '#690F16', fontSize: 13, fontFamily: 'InterSemiBold', textDecorationLine: 'underline' },
  hint: { color: theme.colors.onSurfaceTertiary, fontFamily: 'Inter', fontSize: 12, marginTop: theme.spacing.sm },
  actionBar: {
    flexDirection: 'row', gap: theme.spacing.md, padding: theme.spacing.lg,
    borderTopWidth: 1, borderTopColor: theme.colors.divider, backgroundColor: theme.colors.surface,
  },
  primaryBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: theme.colors.brandSecondary, borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.xl, minHeight: 52, flex: 1,
  },
  primaryBtnText: { color: theme.colors.onBrandSecondary, fontFamily: 'InterExtraBold', fontSize: 13 },
  secondaryBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderWidth: 2, borderColor: theme.colors.brand, borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.xl, minHeight: 52, flex: 1,
  },
  secondaryBtnText: { color: theme.colors.brand, fontFamily: 'InterExtraBold', fontSize: 13 },
  missing: { padding: theme.spacing.xl, color: theme.colors.onSurface },
  legalDisclaimer: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
    alignItems: 'flex-start',
    backgroundColor: '#F8F9FA',
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  legalDisclaimerText: {
    flex: 1,
    color: theme.colors.onSurfaceSecondary,
    fontFamily: 'Inter', fontSize: 12,
    lineHeight: 17,
    
  },
  prefillBanner: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
    alignItems: 'flex-start',
    backgroundColor: theme.colors.goldSoft,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.gold,
  },
  prefillBannerText: {
    flex: 1,
    color: theme.colors.brand,
    fontSize: 12,
    lineHeight: 17,
    fontFamily: 'InterSemiBold',
  },
});
