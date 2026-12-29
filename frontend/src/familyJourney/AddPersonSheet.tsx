/**
 * Family Journey — "Add a person" from the Choose contacts screen
 * (16 Dec 2026, Callistus): type someone in, or pick them from the phone book.
 *
 * Adding here is exactly the same as adding on the Trusted circle screen:
 * the person joins the ONE Trusted circle list (server invitation, same
 * 3-person cap, email needed for the invitation), so Head Out and Trusted
 * circle show them too. The phone's copy is refreshed so Family Journey's
 * picker sees them straight away.
 *
 * Phone book: the phone app opens the phone's own contact picker; the web app
 * uses the browser's picker where one exists (Chrome on Android). Only the one
 * contact she picks is read.
 */
import { refreshCircle } from '../trustedCircle/circleStore';
import React, { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  View, Text, TextInput, Pressable, StyleSheet, Modal, Platform, KeyboardAvoidingView,
  Animated, Easing, ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { theme } from '../theme';
import { focusRingStyle } from '../a11yFocus';
import { GLASS_LITE } from '../ui/glassGate';
import { glassSurface } from '../ui/glass';
import { getCircle, saveCircle, type Contact } from '../women/api';
import { PhoneNumberInput } from '../ui/PhoneNumberInput';
import { fullPhoneProblem, toE164 } from '../phoneCountry';
import { mergeCircle, samePhone } from '../women/circleSync';
import { pickContact, CONTACT_PICKER_AVAILABLE } from '../women/pickContact';
import { MessageLanguageChoice } from '../components/MessageLanguage';
import { useAuth } from '../auth';
import { startingMessageLanguage } from '../messageLanguage';
import { inviteContact, listInvitations, type Permissions } from '../trustedCircle/api';

const c = theme.colors;
const TRUSTED_CIRCLE_RECIPIENT = process.env.EXPO_PUBLIC_TRUSTED_CIRCLE_RECIPIENT === 'true';
export const CIRCLE_MAX = 3;

// Same defaults as the Trusted circle screen (app/women/trusted-circle.tsx).
const DEFAULT_PERMS: Permissions = {
  journey_status: true, expected_arrival: true, missed_checkin: true,
  temp_location: true, emergency_requests: true,
};

export function AddPersonSheet({ visible, token, circleCount, onClose, onAdded }: {
  visible: boolean;
  token: string | null;
  /** People already in the Trusted circle (max 3). */
  circleCount: number;
  onClose: () => void;
  /** Called with the new person's phone once they are in the circle. */
  onAdded: (phone: string, message: string) => void;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [relationship, setRelationship] = useState('');
  const { language: appLanguage } = useAuth();
  const startLang = startingMessageLanguage(appLanguage?.code);
  const [msgLang, setMsgLang] = useState(startLang);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const phoneRef = useRef<ComponentRef<typeof TextInput>>(null);
  const emailRef = useRef<ComponentRef<typeof TextInput>>(null);
  const relRef = useRef<ComponentRef<typeof TextInput>>(null);

  // Same one-move glass animation as the time picker.
  const [mounted, setMounted] = useState(visible);
  const a = useRef(new Animated.Value(0)).current;
  const nativeDriver = Platform.OS !== 'web';
  useEffect(() => {
    if (visible) {
      setMounted(true); setStatus(''); setMsgLang(startLang);
      a.setValue(0);
      Animated.timing(a, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: nativeDriver }).start();
    } else if (mounted) {
      setMounted(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  const reset = () => { setName(''); setPhone(''); setEmail(''); setRelationship(''); setStatus(''); };
  const close = () => {
    Animated.timing(a, { toValue: 0, duration: 170, easing: Easing.in(Easing.cubic), useNativeDriver: nativeDriver })
      .start(() => { reset(); onClose(); });
  };

  const full = circleCount >= CIRCLE_MAX;

  const fromContacts = async () => {
    const r = await pickContact();
    if (!r.ok) {
      if (r.reason === 'denied') setStatus('Contacts access was not allowed. You can still type the details.');
      else if (r.reason === 'error' || r.reason === 'unavailable') setStatus('Could not open your contacts. Please type the details.');
      return;
    }
    setName(r.contact.name); setPhone(r.contact.phone);
    if (r.contact.email) setEmail(r.contact.email);
    setStatus(r.contact.email ? '' : 'Add their email address so the message can reach them.');
    (r.contact.email ? relRef : emailRef).current?.focus();
  };

  const add = async () => {
    // 17 Dec 2026: +91 filled in; saved as E.164 (+919876543210).
    const phoneMsg = fullPhoneProblem(phone);
    if (!name.trim() || phoneMsg) {
      setStatus(!name.trim() ? 'Enter a name for this person.' : phoneMsg!);
      return;
    }
    const number = toE164(phone);
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setStatus('Enter a valid email address. We send them a message there to tap OK.');
      return;
    }
    if (busy || full) return;
    setBusy(true);
    try {
      const local = await getCircle();
      if (local.some(ct => samePhone(ct.phone, number))) {
        setStatus('This number is already in your Trusted circle.');
        return;
      }
      let message: string;
      if (token && TRUSTED_CIRCLE_RECIPIENT) {
        // Adding = inviting, so the person is on the one server list at once.
        const res = await inviteContact(token, {
          name: name.trim(), phone: number, email: email.trim(), permissions: DEFAULT_PERMS,
          relationship: relationship.trim() || undefined,
          kind: 'family',
          language: msgLang,
        });
        // The invitation is already sent: a failed reload here is not a failed add.
        await refreshCircle(token).catch(() => {});
        // Family wording (16 Dec 2026): they get one message and tap OK.
        const first = name.trim().split(/\s+/)[0];
        const ways = [res.invited_by_whatsapp && 'WhatsApp', res.invited_by_push && 'the DHARA app', res.invited_by_email && 'email']
          .filter(Boolean) as string[];
        message = ways.length
          ? `${first} was added. We sent them a message on ${ways.length > 1 ? `${ways.slice(0, -1).join(', ')} and ${ways[ways.length - 1]}` : ways[0]} to tap OK.`
          : `${first} was added. They will get a message to tap OK.`;
      } else {
        const ct: Contact = { id: Date.now().toString(), name: name.trim(), phone: number, notify: true, email: email.trim(), language: msgLang };
        if (relationship.trim()) ct.relationship = relationship.trim();
        await saveCircle([...local, ct]);
        message = `${ct.name} was added to your Trusted circle.`;
      }
      onAdded(number, message);
      Animated.timing(a, { toValue: 0, duration: 170, easing: Easing.in(Easing.cubic), useNativeDriver: nativeDriver })
        .start(() => { reset(); onClose(); });
    } catch (e: any) {
      setStatus(e?.message || 'Could not add this person. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const cardAnim = {
    opacity: a,
    transform: [
      { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
      { scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) },
    ],
  };

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={close} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.wrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined} enabled={Platform.OS !== 'android'}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: a }]}>
          {!GLASS_LITE && <BlurView intensity={12} tint="light" style={StyleSheet.absoluteFill} />}
          <View style={[StyleSheet.absoluteFill, { backgroundColor: GLASS_LITE ? 'rgba(14,39,64,0.45)' : 'rgba(14,39,64,0.08)' }]} />
        </Animated.View>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Close" />
        <Animated.View style={[styles.card, GLASS_LITE ? glassSurface() : styles.clearGlass, cardAnim]} testID="fj-add-person-sheet">
          <View style={styles.head}>
            <Text style={styles.title}>Add a person</Text>
            <Pressable onPress={close} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close" testID="fj-add-close">
              <Ionicons name="close" size={22} color={c.muted} />
            </Pressable>
          </View>
          <Text style={styles.sub}>They join your Trusted circle ({Math.min(circleCount, CIRCLE_MAX)} of {CIRCLE_MAX}) and get one message to tap OK.</Text>

          {full ? (
            <Text style={styles.status}>Your Trusted circle is full (3 of 3). Remove someone in Trusted circle to add a new person.</Text>
          ) : (
            <>
              {CONTACT_PICKER_AVAILABLE && (
                <Pressable onPress={fromContacts} style={(s) => [styles.pickBtn, focusRingStyle(s)]} testID="fj-pick-phonebook" accessibilityRole="button" accessibilityLabel="Pick from phone book">
                  <Ionicons name="book-outline" size={18} color={c.navy} />
                  <Text style={styles.pickTxt}>Pick from phone book</Text>
                </Pressable>
              )}
              <TextInput testID="fj-add-name" value={name} onChangeText={setName} placeholder="Name" placeholderTextColor={c.muted}
                style={styles.input} returnKeyType="next" blurOnSubmit={false} onSubmitEditing={() => phoneRef.current?.focus()} accessibilityLabel="Name" />
              <PhoneNumberInput inputRef={phoneRef} testID="fj-add-phone" returnKeyType="next" onSubmitEditing={() => emailRef.current?.focus()} value={phone} onChangeText={setPhone} placeholder="WhatsApp number" placeholderTextColor={c.muted} boxStyle={styles.input} />
              <TextInput ref={emailRef} testID="fj-add-email" value={email} onChangeText={setEmail} placeholder="Email address" placeholderTextColor={c.muted}
                keyboardType="email-address" autoCapitalize="none" style={styles.input} returnKeyType="next" blurOnSubmit={false} onSubmitEditing={() => relRef.current?.focus()} accessibilityLabel="Email address, required" />
              <TextInput ref={relRef} testID="fj-add-relationship" value={relationship} onChangeText={setRelationship} placeholder="Relationship, e.g. Mother (optional)" placeholderTextColor={c.muted}
                style={styles.input} returnKeyType="done" onSubmitEditing={add} accessibilityLabel="Relationship, optional" />
              <MessageLanguageChoice value={msgLang} onChange={setMsgLang} testID="fj-add-language" />
              {!!status && <Text style={styles.status} accessibilityLiveRegion="polite" testID="fj-add-status">{status}</Text>}
              <Pressable onPress={add} disabled={busy} style={(s) => [styles.addBtn, busy && { opacity: 0.7 }, focusRingStyle(s)]} testID="fj-add-save" accessibilityRole="button" accessibilityLabel="Add and choose">
                {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.addTxt}>Add to my trip</Text>}
              </Pressable>
            </>
          )}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  card: { width: '100%', maxWidth: 380, borderRadius: 28, padding: 20, gap: 10, overflow: 'hidden' },
  clearGlass: {
    backgroundColor: 'rgba(255,255,255,0.72)',
    borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.95)',
    ...Platform.select({
      web: {
        backdropFilter: 'blur(10px) saturate(170%)', WebkitBackdropFilter: 'blur(10px) saturate(170%)',
        boxShadow: '0 18px 40px rgba(11,29,58,0.16), inset 0 1px 0 #fff',
      } as any,
      default: { shadowColor: '#0B1D3A', shadowOpacity: 0.16, shadowRadius: 20, shadowOffset: { width: 0, height: 10 }, elevation: 6 },
    }),
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: theme.fonts.displayBold, fontSize: 18, color: c.ink },
  sub: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, lineHeight: 17 },
  pickBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48, borderRadius: 14,
    borderWidth: 1.5, borderColor: c.navy, backgroundColor: 'rgba(255,255,255,0.6)', marginTop: 4,
  },
  pickTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.navy },
  input: {
    minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: 'rgba(255,255,255,0.85)',
    paddingHorizontal: 14, fontFamily: theme.fonts.body, fontSize: 15, color: c.ink,
  },
  status: { fontFamily: theme.fonts.bodySemiBold, fontSize: 12, color: c.warning, lineHeight: 17 },
  addBtn: { backgroundColor: c.navy, borderRadius: 14, minHeight: 52, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  addTxt: { color: '#fff', fontFamily: theme.fonts.bodyBold, fontSize: 15 },
});
