import { refreshCircle } from '@/src/trustedCircle/circleStore';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, View, Text, TextInput, Pressable, Switch, StyleSheet, ScrollView, KeyboardAvoidingView, Platform, Modal, useWindowDimensions } from 'react-native';
import { useKeyboardInset } from '@/src/ui/useKeyboardInset';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { ScreenHeader } from '@/src/components/dhara/ScreenHeader';
import { getCircle, saveCircle, type Contact } from '@/src/women/api';
import { openPhone } from '@/src/women/helpActions';
import { useAuth } from '@/src/auth';
import { inviteContact, revokeInvitation, type InviteLink, type Permissions } from '@/src/trustedCircle/api';
import { PhoneNumberInput } from '@/src/ui/PhoneNumberInput';
import { fullPhoneProblem, toE164 } from '@/src/phoneCountry';
import { MessageLanguageChoice, PersonLanguageRow } from '@/src/components/MessageLanguage';
import { isMessageLanguage, startingMessageLanguage, type MessageLanguage } from '@/src/messageLanguage';
import { samePhone } from '@/src/women/circleSync';
import { pickContact, CONTACT_PICKER_AVAILABLE } from '@/src/women/pickContact';
// NF-UI-REV-07 (Group G, DHARA UI Revision v2.2.1): presentation-only
// rollback flag + visible keyboard-focus ring + missing a11y labels/targets.
// No API/storage/invite-permission logic changes.
import { UI_REVISION_V1 } from '@/src/designRevision';
import { focusRingStyle } from '@/src/a11yFocus';

const TRUSTED_CIRCLE_RECIPIENT = process.env.EXPO_PUBLIC_TRUSTED_CIRCLE_RECIPIENT === 'true';

const c = theme.colors;
const TC_V2 = process.env.EXPO_PUBLIC_TRUSTED_CIRCLE_V2 === 'true';

// Matches the labels shown on the recipient's own invite screen
// (app/invite/[id].tsx PERM_LABEL) so owner and recipient see identical wording.
const PERM_FIELDS: { key: keyof Permissions; label: string }[] = [
  { key: 'journey_status', label: 'Journey status updates' },
  { key: 'expected_arrival', label: 'Expected arrival time' },
  { key: 'missed_checkin', label: 'Missed check-in alerts' },
  { key: 'temp_location', label: 'Temporary location (only while a journey is active)' },
  { key: 'emergency_requests', label: 'Emergency help requests' },
];
const DEFAULT_PERMS: Permissions = {
  journey_status: true, expected_arrival: true, missed_checkin: true,
  // 14 Dec 2026: live location is what makes Head Out useful to them, so it is
  // on by default (shared only while a journey is active).
  temp_location: true, emergency_requests: true,
};

export default function TrustedCircle() {
  const { token: authToken, user, language: appLanguage } = useAuth();
  const [list, setList] = useState<Contact[]>([]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [relationship, setRelationship] = useState('');
  // The language DHARA writes to this person in (24 Dec 2026).
  const startLang = startingMessageLanguage(appLanguage?.code);
  const [msgLang, setMsgLang] = useState<MessageLanguage>(startLang);
  const [draftLangs, setDraftLangs] = useState<Record<string, MessageLanguage>>({});
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(true);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  const { open: kbOpen, webInset: webKb } = useKeyboardInset();
  const phoneRef = useRef<ComponentRef<typeof TextInput>>(null);
  const emailRef = useRef<ComponentRef<typeof TextInput>>(null);
  const relRef = useRef<ComponentRef<typeof TextInput>>(null);

  // Real invite/connection state from the backend (replaces the old
  // in-memory-only "invited" flag, which forgot everything on screen leave
  // and never reflected actual accept/decline/revoke status).
  const [sentInvites, setSentInvites] = useState<InviteLink[]>([]);
  const [draftPerms, setDraftPerms] = useState<Record<string, Permissions>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [inviteBusyId, setInviteBusyId] = useState<string | null>(null);

  // 15 Dec 2026 (Callistus): ONE list. The server's invitations are the
  // Trusted circle, so this screen, Head Out and every phone on the account
  // show the same people. The phone keeps a copy for Silent alert / SOS.
  const serverMode = !!authToken && TRUSTED_CIRCLE_RECIPIENT;
  // No reply from the server: say so and try again by itself, never "No one yet".
  const [problem, setProblem] = useState(false);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadRef = useRef<() => Promise<void>>(async () => {});
  const load = async () => {
    try {
      const local = await getCircle();
      if (!serverMode) { setList(local); return; }
      setList(local);   // the phone's copy at once, the server's a moment later
      setSentInvites(await refreshCircle(authToken!));
      setList(await getCircle());
      setProblem(false);
    } catch {
      setProblem(true);
      if (retry.current) clearTimeout(retry.current);
      retry.current = setTimeout(() => { void loadRef.current(); }, 5000);
    } finally {
      setBusy(false);
    }
  };
  loadRef.current = load;
  useEffect(() => () => { if (retry.current) clearTimeout(retry.current); }, []);
  const refreshInvites = () => { void load(); };
  useEffect(refreshInvites, [authToken]);
  // 14 Dec 2026: re-read on every visit, so tapping the "accepted" push
  // shows the green Accepted tick straight away.
  useFocusEffect(useCallback(() => { refreshInvites(); }, [authToken]));

  const inviteFor = (ct: Contact) => ct.linkId
    ? sentInvites.find(inv => inv.id === ct.linkId)
    : sentInvites.find(inv => samePhone(inv.contact_phone, ct.phone));

  const languageFor = (ct: Contact): MessageLanguage =>
    draftLangs[ct.id] ?? (isMessageLanguage(ct.language) ? ct.language : startLang);

  const inviteStatusText = (res: Awaited<ReturnType<typeof inviteContact>>, ct: { name: string; email?: string }) => {
    if (res.invited_by_whatsapp) return `Invitation sent to ${ct.name} on WhatsApp${res.invited_by_email ? ' and by email' : ''}. Once they accept, they get your Head Out alerts on WhatsApp, without installing DHARA.`;
    if (res.invited_by_email) return `Invitation emailed to ${ct.name} at ${ct.email}. They can accept without installing DHARA.`;
    if (res.email_pending) return `Saved, but the email to ${ct.name} could not be sent. Tell them to install DHARA, or try again later.`;
    if (res.matched_existing_user) return `Invitation sent to ${ct.name} in DHARA.`;
    return `Invitation saved for ${ct.name}.`;
  };

  const sendInvite = async (ct: Contact) => {
    if (!authToken) return;
    setInviteBusyId(ct.id);
    try {
      const perms = draftPerms[ct.id] || DEFAULT_PERMS;
      // A43: send the email too. If this contact has no DHARA account, the
      // server invites them by email instead of leaving them unreachable.
      const res = await inviteContact(authToken, {
        name: ct.name, phone: ct.phone, email: ct.email ?? '',
        permissions: perms, relationship: ct.relationship, language: languageFor(ct),
      });
      refreshInvites();
      setExpandedId(null);
      // Say what actually happened, so she is never left believing someone
      // was contacted when nothing went out.
      if (res.invited_by_whatsapp) {
        setStatus(`Invitation sent to ${ct.name} on WhatsApp${res.invited_by_email ? ' and by email' : ''}. Once they accept, they get your Head Out alerts on WhatsApp, without installing DHARA.`);
      } else if (res.invited_by_email) {
        setStatus(`Invitation emailed to ${ct.name} at ${ct.email}. They can accept without installing DHARA.`);
      } else if (res.email_pending) {
        setStatus(`Saved, but the email to ${ct.name} could not be sent. Tell them to install DHARA, or try again later.`);
      } else if (res.matched_existing_user) {
        setStatus(`Invitation sent to ${ct.name} in DHARA with the permissions you chose.`);
      } else if (ct.email) {
        setStatus(`Invitation saved for ${ct.name}.`);
      } else {
        setStatus(`Invitation saved for ${ct.name}. They have no DHARA account and no email address, so nothing could be sent — add an email address so they can be reached.`);
      }
    } catch {
      setStatus('Could not send invitation. Try again.');
    } finally {
      setInviteBusyId(null);
    }
  };

  const revoke = async (invite: InviteLink) => {
    if (!authToken) return;
    setInviteBusyId(invite.id);
    try {
      await revokeInvitation(authToken, invite.id);
      await load();
      setStatus(`${invite.contact_name} was removed from your circle and no longer gets your alerts.`);
    } finally {
      setInviteBusyId(null);
    }
  };

  const add = async () => {
    // 17 Dec 2026: +91 filled in; saved as E.164 (+919876543210).
    const phoneMsg = fullPhoneProblem(phone);
    if (!name.trim() || phoneMsg) {
      setStatus(!name.trim() ? 'Enter a name for this person.' : phoneMsg!);
      return;
    }
    const number = toE164(phone);
    // Email is now mandatory — it links the invitation when the guardian registers.
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setStatus('Enter a valid email address for this person. They need it to receive the invitation and to link their account.');
      return;
    }
    if (busy || list.length >= 3) return;
    if (list.some(ct => samePhone(ct.phone, number))) { setStatus('This number is already in your circle.'); return; }
    if (serverMode) {
      // Adding = inviting, so the person is on the one server list at once.
      setBusy(true);
      try {
        const who = { name: name.trim(), email: email.trim() };
        const res = await inviteContact(authToken!, {
          name: who.name, phone: number, email: who.email, permissions: DEFAULT_PERMS,
          relationship: relationship.trim() || undefined, language: msgLang,
        });
        setName(''); setPhone(''); setEmail(''); setRelationship('');
        await load();
        setStatus(inviteStatusText(res, who));
      } catch (e: any) {
        setStatus(e?.message || 'Could not add this person. Please try again.');
        setBusy(false);
      }
      return;
    }
    const newContact: Contact = { id: Date.now().toString(), name: name.trim(), phone: number, notify: true, language: msgLang };
    newContact.email = email.trim();
    if (relationship.trim()) newContact.relationship = relationship.trim();
    const next = [...list, newContact];
    setBusy(true);
    try { await saveCircle(next); setList(next); setName(''); setPhone(''); setEmail(''); setRelationship(''); setStatus(`${newContact.name} added. Tap "Send invitation" on their card when you're ready.`); }
    catch { setStatus('Could not save contact. Please try again.'); }
    finally { setBusy(false); }
  };
  const remove = async (id: string) => {
    if (busy) return;
    const target = list.find(x => x.id === id);
    const link = target ? inviteFor(target) : undefined;
    if (serverMode && link && (link.status === 'pending' || link.status === 'accepted')) {
      // Removing cancels the invitation everywhere (Head Out, other phones).
      setBusy(true);
      try { await revoke(link); } finally { setBusy(false); }
      return;
    }
    const next = list.filter(x => x.id !== id); setBusy(true);
    try { await saveCircle(next); setList(next); setStatus('Contact removed.'); }
    catch { setStatus('Could not remove contact. Please try again.'); }
    finally { setBusy(false); }
  };

  // 14 Dec 2026 (owner: "make it clean and clear"): one card per person with
  // its invitation state inside the card, and "Add a person" as a button at
  // the top that opens the form there.
  const [showAdd, setShowAdd] = useState(false);

  const permsPanel = (ct: Contact, isBusy: boolean) => {
    const perms = draftPerms[ct.id] || DEFAULT_PERMS;
    return (
      <View style={styles.permPanel}>
        <Text style={styles.permPanelTitle}>What {ct.name} can see</Text>
        {PERM_FIELDS.map(f => (
          <View key={f.key} style={styles.permToggleRow}>
            <Text style={styles.permToggleLabel}>{f.label}</Text>
            <Switch
              testID={`circle-perm-${f.key}-${ct.id}`}
              accessibilityLabel={`${f.label} for ${ct.name}`}
              value={!!perms[f.key]}
              onValueChange={(v) => setDraftPerms(cur => ({ ...cur, [ct.id]: { ...perms, [f.key]: v } }))}
            />
          </View>
        ))}
        {languageChoice(ct)}
        <View style={styles.permActionsRow}>
          <Pressable
            testID={`circle-perm-cancel-${ct.id}`}
            style={(s) => [styles.ghostBtn, focusRingStyle(s)]}
            onPress={() => setExpandedId(null)}
            accessibilityRole="button"
            accessibilityLabel="Cancel"
          ><Text style={styles.ghostBtnTxt}>Cancel</Text></Pressable>
          <Pressable
            testID={`circle-perm-send-${ct.id}`}
            disabled={isBusy}
            style={(s) => [styles.primaryBtn, { flex: 1 }, focusRingStyle(s)]}
            onPress={() => sendInvite(ct)}
            accessibilityRole="button"
            accessibilityLabel={`Send invitation to ${ct.name}`}
            accessibilityState={{ disabled: isBusy, busy: isBusy }}
          ><Text style={styles.primaryBtnTxt}>{isBusy ? 'Sending…' : 'Send invitation'}</Text></Pressable>
        </View>
      </View>
    );
  };

  const languageChoice = (ct: Contact) => (
    <MessageLanguageChoice
      value={languageFor(ct)}
      onChange={(code) => setDraftLangs(cur => ({ ...cur, [ct.id]: code }))}
      testID={`circle-language-${ct.id}`}
    />
  );

  /** The bottom of each person's card: what is going on with the invitation. */
  const renderInvite = (ct: Contact) => {
    const invite = inviteFor(ct);
    const isBusy = inviteBusyId === ct.id || (!!invite && inviteBusyId === invite.id);

    if (invite?.status === 'accepted') {
      return (
        <View style={styles.cardFooter}>
          <View style={styles.footerLine}>
            <Ionicons name="shield-checkmark-outline" size={16} color={c.success} />
            <Text style={styles.footerOk}>Gets your Head Out alerts</Text>
          </View>
          <Pressable
            testID={`circle-revoke-${ct.id}`}
            disabled={isBusy}
            onPress={() => revoke(invite)}
            hitSlop={8}
            style={(s) => [styles.linkBtn, focusRingStyle(s)]}
            accessibilityRole="button"
            accessibilityLabel={`Stop sharing with ${ct.name}`}
            accessibilityState={{ disabled: isBusy, busy: isBusy }}
          ><Text style={styles.linkDanger}>{isBusy ? 'Stopping…' : 'Stop sharing'}</Text></Pressable>
        </View>
      );
    }
    if (invite?.status === 'pending') {
      return (
        <View style={styles.cardFooter}>
          <View style={styles.footerLine}>
            <Ionicons name="time-outline" size={16} color={c.muted} />
            <Text style={styles.footerMuted}>Waiting for {ct.name} to accept</Text>
          </View>
          <Pressable
            testID={`circle-cancel-invite-${ct.id}`}
            disabled={isBusy}
            onPress={() => revoke(invite)}
            hitSlop={8}
            style={(s) => [styles.linkBtn, focusRingStyle(s)]}
            accessibilityRole="button"
            accessibilityLabel={`Cancel the invitation to ${ct.name}`}
          ><Text style={styles.linkMuted}>Cancel</Text></Pressable>
        </View>
      );
    }
    if (expandedId === ct.id) return <View style={styles.cardFooterCol}>{permsPanel(ct, isBusy)}</View>;
    const again = invite?.status === 'declined' || invite?.status === 'revoked';
    return (
      <View style={styles.cardFooterCol}>
        {again && (
          <Text style={styles.footerMuted}>
            {invite?.status === 'declined' ? `${ct.name} declined the last invitation.` : `Sharing with ${ct.name} was stopped.`}
          </Text>
        )}
        {languageChoice(ct)}
        {/* 14 Dec 2026 (owner): a clear button, sent in one tap. */}
        <Pressable
          testID={again ? `circle-reinvite-${ct.id}` : `circle-invite-${ct.id}`}
          disabled={!authToken || isBusy}
          onPress={() => sendInvite(ct)}
          style={(s) => [styles.primaryBtn, (!authToken || isBusy) && { opacity: 0.6 }, focusRingStyle(s)]}
          accessibilityRole="button"
          accessibilityLabel={`Send invitation to ${ct.name}`}
          accessibilityState={{ disabled: !authToken || isBusy, busy: isBusy }}
        >
          <Ionicons name="paper-plane-outline" size={16} color="#fff" />
          <Text style={styles.primaryBtnTxt}>{isBusy ? 'Sending…' : again ? 'Invite again' : 'Send invitation'}</Text>
        </Pressable>
        <Pressable
          testID={`circle-invite-options-${ct.id}`}
          disabled={!authToken}
          onPress={() => setExpandedId(ct.id)}
          hitSlop={6}
          style={(s) => [styles.linkBtn, { alignSelf: 'center' }, focusRingStyle(s)]}
          accessibilityRole="button"
          accessibilityLabel={`Choose what ${ct.name} can see before inviting`}
        ><Text style={styles.linkNavy}>Choose what they can see</Text></Pressable>
      </View>
    );
  };

  const openAdd = () => { setStatus(''); setMsgLang(startLang); setShowAdd(true); };
  // 15 Dec 2026: fill the form from ONE contact the person picks.
  const fromContacts = async () => {
    const r = await pickContact();
    if (!r.ok) {
      if (r.reason === 'denied') setStatus('Contacts access was not allowed. You can still type the details.');
      else if (r.reason === 'error') setStatus('Could not open your contacts. Please type the details.');
      return;
    }
    setName(r.contact.name); setPhone(r.contact.phone);
    if (r.contact.email) setEmail(r.contact.email);
    setStatus(r.contact.email ? '' : 'Add their email address to send the invitation.');
    (r.contact.email ? relRef : emailRef).current?.focus();
  };
  const closeAdd = () => { setShowAdd(false); setName(''); setPhone(''); setEmail(''); setRelationship(''); };
  const addAndClose = async () => {
    const before = list.length;
    await add();
    // add() saves and clears the fields on success.
    setTimeout(() => setList(cur => { if (cur.length > before) setShowAdd(false); return cur; }), 0);
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined} enabled={Platform.OS !== 'android'} testID="trusted-circle-screen">
      <ScreenHeader title="Trusted circle" subtitle={`${list.length} of 3 people`} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40 }}>
        <Text testID="circle-disclosure" style={styles.intro}>
          The people who get your Head Out alerts once they accept your invitation: in the DHARA app and on WhatsApp.
        </Text>

        {/* Add a person: a button at the top that opens the form right here. */}
        <Pressable
          testID="circle-open-add"
          disabled={list.length >= 3}
          style={(s) => [styles.addPersonBtn, list.length >= 3 && styles.addPersonBtnOff, focusRingStyle(s)]}
          onPress={openAdd}
          accessibilityRole="button"
          accessibilityLabel={list.length >= 3 ? 'Circle full, 3 of 3' : 'Add a person'}
          accessibilityState={{ disabled: list.length >= 3 }}
        >
          <Ionicons name={list.length >= 3 ? 'checkmark-done-outline' : 'person-add-outline'} size={18} color={list.length >= 3 ? c.muted : '#fff'} />
          <Text style={[styles.addPersonTxt, list.length >= 3 && { color: c.muted }]}>
            {list.length >= 3 ? 'Circle full (3 of 3)' : 'Add a person'}
          </Text>
        </Pressable>

        {/* 14 Dec 2026 (owner): the form floats up as a sheet when tapped. */}
        {/* 14 Dec 2026 (owner): the keyboard must never cover the field being typed in.
            Phones: KeyboardAvoidingView lifts the whole sheet above the keyboard.
            Web (home-screen app): the browser keyboard does not shrink a fixed
            sheet, so it is lifted by the keyboard height from visualViewport.
            The fields scroll inside the sheet if a small screen runs out of room. */}
        <Modal visible={showAdd && list.length < 3} transparent animationType="slide" onRequestClose={closeAdd} statusBarTranslucent navigationBarTranslucent>
          <KeyboardAvoidingView style={[styles.sheetWrap, { paddingBottom: webKb }]} behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}>
          <Pressable style={styles.sheetBackdrop} onPress={closeAdd} accessibilityLabel="Close" />
          <View style={[styles.sheet, { paddingBottom: (kbOpen ? 0 : insets.bottom) + 16, maxHeight: winH - insets.top - 24 - webKb }]} testID="circle-add-form">
            <View style={styles.sheetHandle} />
            <View style={styles.addHead}>
              <Text style={styles.addTitle}>Add a person</Text>
              <Pressable testID="circle-close-add" onPress={closeAdd} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
                <Ionicons name="close" size={22} color={c.muted} />
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" bounces={false} style={{ flexShrink: 1 }}>
            {CONTACT_PICKER_AVAILABLE && (
              <Pressable
                testID="circle-pick-contact"
                onPress={fromContacts}
                style={(s) => [styles.pickBtn, focusRingStyle(s)]}
                accessibilityRole="button"
                accessibilityLabel="Pick from your contacts"
              >
                <Ionicons name="book-outline" size={18} color={c.navy} />
                <Text style={styles.pickBtnTxt}>Pick from contacts</Text>
              </Pressable>
            )}
            <TextInput testID="circle-name" autoFocus returnKeyType="next" blurOnSubmit={false} onSubmitEditing={() => phoneRef.current?.focus()} value={name} onChangeText={setName} placeholder="Name" placeholderTextColor={c.muted} style={styles.input} accessibilityLabel="Name" />
            <PhoneNumberInput inputRef={phoneRef} testID="circle-phone" returnKeyType="next" onSubmitEditing={() => emailRef.current?.focus()} value={phone} onChangeText={setPhone} placeholder="WhatsApp number" placeholderTextColor={c.muted} boxStyle={styles.input} />
            {/* Email is mandatory — it links the invitation when the guardian registers. */}
            <TextInput
              ref={emailRef}
              testID="circle-email"
              returnKeyType="next"
              blurOnSubmit={false}
              onSubmitEditing={() => relRef.current?.focus()}
              value={email}
              onChangeText={setEmail}
              placeholder="Email address"
              placeholderTextColor={c.muted}
              keyboardType="email-address"
              autoCapitalize="none"
              style={styles.input}
              accessibilityLabel="Email address, required"
            />
            <TextInput ref={relRef} testID="circle-relationship" returnKeyType="done" onSubmitEditing={addAndClose} value={relationship} onChangeText={setRelationship} placeholder="Relationship, e.g. Mother (optional)" placeholderTextColor={c.muted} style={styles.input} accessibilityLabel="Relationship, optional" />
            <MessageLanguageChoice value={msgLang} onChange={setMsgLang} testID="circle-language" />
            {!!status && <Text testID="circle-status" accessibilityLiveRegion="polite" style={styles.formError}>{status}</Text>}
            </ScrollView>
            <View style={styles.permActionsRow}>
              <Pressable testID="circle-cancel-add" onPress={closeAdd} style={(s) => [styles.ghostBtn, focusRingStyle(s)]} accessibilityRole="button" accessibilityLabel="Cancel">
                <Text style={styles.ghostBtnTxt}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="circle-add"
                disabled={busy}
                style={(s) => [styles.primaryBtn, { flex: 1 }, focusRingStyle(s)]}
                onPress={addAndClose}
                accessibilityRole="button"
                accessibilityLabel="Add to circle"
                accessibilityState={{ disabled: busy, busy }}
              ><Text style={styles.primaryBtnTxt}>{busy ? 'Please wait…' : 'Add to circle'}</Text></Pressable>
            </View>
          </View>
          </KeyboardAvoidingView>
        </Modal>

        {!showAdd && !!status && (
          <View style={styles.statusBox}>
            <Ionicons name="information-circle-outline" size={18} color={c.navy} />
            <Text testID="circle-status" accessibilityLiveRegion="polite" style={styles.statusTxt}>{status}</Text>
            <Pressable onPress={() => setStatus('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Dismiss">
              <Ionicons name="close" size={16} color={c.muted} />
            </Pressable>
          </View>
        )}

        {serverMode && problem && !showAdd && (
          <View style={styles.statusBox} testID="circle-problem" accessibilityRole="alert">
            <ActivityIndicator size="small" color={c.navy} />
            <Text style={styles.statusTxt}>Could not load your Trusted circle. Trying again…</Text>
            <Pressable onPress={() => { void load(); }} hitSlop={10} accessibilityRole="button" testID="circle-try-now">
              <Text style={styles.tryNow}>Try again</Text>
            </Pressable>
          </View>
        )}

        {list.length === 0 && !showAdd && busy && (
          <View style={styles.empty} testID="circle-loading">
            <ActivityIndicator color={c.navy} />
            <Text style={styles.emptyTxt}>Loading your Trusted circle…</Text>
          </View>
        )}
        {list.length === 0 && !showAdd && !busy && !problem && (
          <View style={styles.empty}>
            <Ionicons name="people-outline" size={30} color={c.muted} />
            <Text style={styles.emptyTxt}>No one yet. Add up to 3 people you trust.</Text>
          </View>
        )}

        {list.map(ct => {
          const inv = TRUSTED_CIRCLE_RECIPIENT ? inviteFor(ct) : undefined;
          const st = inv?.status;
          return (
            <View key={ct.id} style={styles.card}>
              <View style={styles.cardTop}>
                <View style={styles.avatar}><Text style={styles.avatarTxt}>{ct.name.charAt(0).toUpperCase()}</Text></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={styles.nameRow}>
                    <Text style={styles.rowName} numberOfLines={1}>{ct.name}</Text>
                    {st === 'accepted' && (
                      <View testID={`circle-accepted-${ct.id}`} style={styles.acceptedBadge} accessibilityLabel={`${ct.name} accepted your invitation`}>
                        <Ionicons name="checkmark-circle" size={13} color="#fff" />
                        <Text style={styles.acceptedBadgeTxt}>Accepted</Text>
                      </View>
                    )}
                    {st === 'pending' && (
                      <View testID={`circle-waiting-${ct.id}`} style={styles.waitingBadge}>
                        <Text style={styles.waitingBadgeTxt}>Invite sent</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.rowPhone} numberOfLines={1}>
                    {ct.relationship ? `${ct.relationship} · ` : ''}{ct.phone}
                  </Text>
                  {TC_V2 && !!ct.email && <Text style={styles.rowPhone} numberOfLines={1}>{ct.email}</Text>}
                  {/* 18 Dec 2026 (Callistus): see at a glance who gets WhatsApp. */}
                  {st === 'accepted' && (
                    <Text testID={`circle-wa-${ct.id}`} style={[styles.waLine, !inv?.whatsapp_on && styles.waLineOff]} numberOfLines={1}>
                      {inv?.whatsapp_on
                        ? (inv?.invitee_user_id ? 'Alerts: DHARA app + WhatsApp' : 'Alerts: WhatsApp')
                        : (inv?.invitee_user_id ? 'Alerts: DHARA app only (no WhatsApp number)' : 'No WhatsApp number')}
                    </Text>
                  )}
                </View>
                <Pressable
                  testID={`circle-call-${ct.id}`}
                  onPress={async () => setStatus(await openPhone(ct.phone))}
                  style={(s) => [styles.iconBtn, focusRingStyle(s)]}
                  accessibilityRole="button"
                  accessibilityLabel={`Call ${ct.name}`}
                ><Ionicons name="call-outline" size={19} color={c.navy} /></Pressable>
                <Pressable
                  testID={`circle-remove-${ct.id}`}
                  disabled={busy}
                  onPress={() => remove(ct.id)}
                  style={(s) => [styles.iconBtn, focusRingStyle(s)]}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${ct.name} from trusted circle`}
                ><Ionicons name="trash-outline" size={19} color={c.error} /></Pressable>
              </View>
              {inv && (st === 'accepted' || st === 'pending') && (
                <PersonLanguageRow
                  link={inv}
                  token={authToken}
                  onSaved={(change) => setSentInvites(cur => cur.map(l => l.id === inv.id ? { ...l, ...change } : l))}
                  style={styles.languageRow}
                />
              )}
              {TRUSTED_CIRCLE_RECIPIENT && renderInvite(ct)}
            </View>
          );
        })}

        {list.length >= 3 && <Text style={styles.full}>Up to 3 people for now. Remove someone to add another.</Text>}
        {!!user?.is_guest && <Text testID="circle-guest-alert-note" style={styles.full}>Silent alerts need a free account. As a guest, nobody gets one.</Text>}
        <Pressable
          testID="circle-prepare-alert"
          style={(s) => [styles.secondaryBtn, focusRingStyle(s)]}
          onPress={() => router.dismissTo('/women/silent-alert')}
          accessibilityRole="button"
          accessibilityLabel="Send a silent alert"
        >
          <Ionicons name="chatbubble-ellipses-outline" size={17} color={c.navy} />
          <Text style={styles.secondaryBtnTxt}>Send a silent alert</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: c.background },
  intro: { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted, lineHeight: 19, marginBottom: 14 },
  pickBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: c.navy, borderRadius: 12, paddingVertical: 10, marginBottom: 10 },
  pickBtnTxt: { color: c.navy, fontFamily: theme.fonts.bodyBold, fontSize: 14 },
  addPersonBtn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: c.navy, borderRadius: 14, minHeight: 48, marginBottom: 16 },
  addPersonTxt: { color: '#fff', fontFamily: theme.fonts.bodyBold, fontSize: 15 },
  addPersonBtnOff: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.lines },
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  sheetBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(8,20,40,0.45)' },
  sheet: { backgroundColor: c.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 18, paddingTop: 8 },
  sheetHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.lines, marginBottom: 12 },
  addHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  addTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: c.ink },
  input: { backgroundColor: c.background, borderWidth: 1, borderColor: c.lines, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontFamily: theme.fonts.body, fontSize: 14, color: c.ink, marginBottom: 10 },
  formError: { fontFamily: theme.fonts.body, fontSize: 12, color: c.error, marginBottom: 6 },
  statusBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, backgroundColor: c.surface, borderWidth: 1, borderColor: c.lines, borderRadius: 12, padding: 12, marginBottom: 14 },
  tryNow: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: c.navy, paddingVertical: 6 },
  statusTxt: { flex: 1, fontFamily: theme.fonts.body, fontSize: 12.5, color: c.ink, lineHeight: 18 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 28 },
  emptyTxt: { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted },
  card: { backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: c.lines, marginBottom: 12, overflow: 'hidden' },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 10 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.navySoft, alignItems: 'center', justifyContent: 'center' },
  avatarTxt: { fontFamily: theme.fonts.displayBold, fontSize: 16, color: c.navy },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowName: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: c.ink, flexShrink: 1 },
  rowPhone: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, marginTop: 1 },
  waLine: { fontFamily: theme.fonts.body, fontSize: 11.5, color: '#1E7A46', marginTop: 2 },
  waLineOff: { color: '#A15C00' },
  acceptedBadge: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: c.success, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  acceptedBadgeTxt: { fontFamily: theme.fonts.bodySemiBold, fontSize: 11, color: '#fff' },
  waitingBadge: { backgroundColor: c.navySoft, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  waitingBadgeTxt: { fontFamily: theme.fonts.bodySemiBold, fontSize: 11, color: c.navy },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  languageRow: { paddingHorizontal: 14, paddingBottom: 8 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1, borderTopColor: c.lines },
  cardFooterCol: { gap: 6, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 6, borderTopWidth: 1, borderTopColor: c.lines },
  footerLine: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  footerOk: { fontFamily: theme.fonts.bodySemiBold, fontSize: 13, color: c.success },
  footerMuted: { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted, flexShrink: 1 },
  linkBtn: { minHeight: 32, justifyContent: 'center' },
  linkDanger: { fontFamily: theme.fonts.bodySemiBold, fontSize: 13, color: c.error },
  linkMuted: { fontFamily: theme.fonts.bodySemiBold, fontSize: 13, color: c.muted },
  linkNavy: { fontFamily: theme.fonts.bodySemiBold, fontSize: 12.5, color: c.navy },
  primaryBtn: { flexDirection: 'row', gap: 8, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: c.navy, paddingHorizontal: 14 },
  primaryBtnTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: '#fff' },
  ghostBtn: { minHeight: 44, paddingHorizontal: 18, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.lines, backgroundColor: c.background },
  ghostBtnTxt: { fontFamily: theme.fonts.bodySemiBold, fontSize: 14, color: c.muted },
  secondaryBtn: { flexDirection: 'row', gap: 8, marginTop: 8, minHeight: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: c.navy, backgroundColor: 'transparent' },
  secondaryBtnTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.navy },
  full: { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted, marginVertical: 8, textAlign: 'center' },
  permPanel: { paddingVertical: 4 },
  permPanelTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: c.ink, marginBottom: 6 },
  permToggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 40 },
  permToggleLabel: { flex: 1, fontFamily: theme.fonts.body, fontSize: 12.5, color: c.ink, paddingRight: 12 },
  permActionsRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
});
