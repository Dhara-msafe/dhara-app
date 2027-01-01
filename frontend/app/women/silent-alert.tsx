import { onCircle, onRestored } from '@/src/restore/changed';
import { formatDateTimeDMY } from '@/src/dateFormat';
import { useCallback, useRef, useState } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet, ActivityIndicator, Switch } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { alertPermissionBlocked } from '@/src/permissions/setup';
import { pickEmergencyFix, EMERGENCY_FIX_TIMEOUT_MS } from '@/src/permissions/core';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { ScreenHeader } from '@/src/components/dhara/ScreenHeader';
import { EmergencyWarning } from '@/src/components/EmergencyWarning';
import { getCircle, type Contact, getSilentAlertEvidencePref, setSilentAlertEvidencePref } from '@/src/women/api';
import { listAcceptedRecipients, sendSilentAlert, type InviteLink } from '@/src/trustedCircle/api';
import { crossAlert } from '@/src/utils/crossAlert';
import { useEvidenceRecorder } from '@/src/women/EvidenceRecorderProvider';
import { triggerFromSilentAlert, describeEvidenceFailure } from '@/src/women/safetyTriggerCoordinator';
import { useAuth } from '@/src/auth';
import { theme } from '@/src/theme';
import { GuestAccountButton } from '@/src/components/GuestAccountButton';
import { openPhone } from '@/src/women/helpActions';
// NF-UI-REV-09 (Group H, DHARA UI Revision v2.2.1): presentation-only
// rollback flag + visible keyboard-focus ring + missing a11y labels. No
// alert/evidence/outbound logic changes.
import { UI_REVISION_V1 } from '@/src/designRevision';
import { focusRingStyle } from '@/src/a11yFocus';

const c = theme.colors;
// Feature flag — toggle UI only shown when env var is true (QA/dev builds).
const SILENT_EVIDENCE_ENABLED = process.env.EXPO_PUBLIC_SILENT_ALERT_EVIDENCE_V1 === 'true';
const message = 'I need help. Please contact me and help me reach safety. If I am in immediate danger, contact emergency services.';

export default function SilentAlert() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, token } = useAuth();
  const { startTriggerRecording, recorderState, recordingOwner } = useEvidenceRecorder();

  const [contacts, setContacts]       = useState<Contact[]>([]);
  const [location, setLocation]       = useState('');
  const [coords, setCoords]           = useState<{ lat: number; lng: number; accuracy?: number | null } | null>(null);
  const [people, setPeople]           = useState<InviteLink[]>([]);
  const [sending, setSending]         = useState(false);
  const [sentNote, setSentNote]       = useState('');
  const [status, setStatus]           = useState('');
  const [busy, setBusy]               = useState(false);
  // Toggle only matters when flag is true; default OFF per spec.
  const [evidenceEnabled, setEvidenceEnabled] = useState(false);
  const request = useRef(0);

  useFocusEffect(useCallback(() => {
    let active = true;
    const readCircle = () => getCircle()
      .then(list => { if (active) setContacts(list); })
      .catch(() => {});
    void readCircle();
    const offCircle = onCircle(() => { void readCircle(); });
    const offRestored = onRestored(() => { if (SILENT_EVIDENCE_ENABLED) getSilentAlertEvidencePref().then(v => { if (active) setEvidenceEnabled(v); }); });
    if (token && !user?.is_guest) listAcceptedRecipients(token).then(list => { if (active) setPeople(list); }).catch(() => {});
    if (SILENT_EVIDENCE_ENABLED) {
      getSilentAlertEvidencePref().then(v => { if (active) setEvidenceEnabled(v); });
    }
    return () => { active = false; offCircle(); offRestored(); request.current++; setBusy(false); };
  }, [token, user?.is_guest]));

  const toggleEvidence = async (val: boolean) => {
    setEvidenceEnabled(val);
    await setSilentAlertEvidencePref(val);
  };

  const addLocation = async () => {
    const id = ++request.current;
    setBusy(true); setStatus('');
    try {
      // GPS switched off: say so plainly instead of waiting for a fix that cannot come.
      const servicesOn = await Location.hasServicesEnabledAsync().catch(() => true);
      if (!servicesOn) throw new Error('Location is switched off on this phone. Turn it on in quick settings, or send the alert without it.');
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        if (permission.canAskAgain === false) {
          alertPermissionBlocked('Location is turned off for DHARA', 'To add your location to alerts, allow Location for DHARA in your phone settings.');
        }
        throw new Error('Location permission was not granted. You can still prepare a message without it.');
      }
      // Never hang an emergency on a slow fix: wait at most 10 s, then use the
      // phone's last known position if it is recent (src/permissions/core.ts).
      const fresh = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), EMERGENCY_FIX_TIMEOUT_MS)),
      ]);
      const last = fresh ? null : await Location.getLastKnownPositionAsync().catch(() => null);
      if (request.current !== id) return;
      const fix = pickEmergencyFix(fresh, last, Date.now());
      if (!fix) throw new Error('Could not find your location in time. Try again outdoors, or send the alert without it.');
      const { point, stale } = fix;
      setLocation(`My ${stale ? 'last known ' : ''}location at ${formatDateTimeDMY(point.timestamp)}: https://maps.google.com/?q=${point.coords.latitude},${point.coords.longitude}`);
      setCoords({ lat: point.coords.latitude, lng: point.coords.longitude, accuracy: point.coords.accuracy ?? null });
    } catch (e: any) { if (request.current === id) setStatus(e.message || 'Location unavailable. Continue without location.'); }
    finally { if (request.current === id) setBusy(false); }
  };

  /** 17 Dec 2026: one tap sends to the trusted circle (push / WhatsApp). */
  const doSend = async () => {
    if (!token || sending) return;
    setSending(true); setStatus(''); setSentNote('');
    let evidenceNotice = '';
    try {
      if (SILENT_EVIDENCE_ENABLED && evidenceEnabled) {
        const scope = user?.id || 'device';
        const result = await triggerFromSilentAlert({ scope, startEvidenceRecording: startTriggerRecording });
        if (!result.flagOff && !result.evidenceStarted) evidenceNotice = describeEvidenceFailure(result.evidenceFailureReason) + ' ';
      }
      const r = await sendSilentAlert(token, coords);
      const parts: string[] = [];
      if (r.push) parts.push(`${r.push} in the DHARA app`);
      if (r.whatsapp) parts.push(`${r.whatsapp} on WhatsApp`);
      // One person can get both (17 Dec 2026), so the count is people reached.
      setSentNote(r.sent > 0
        ? `Alert sent to ${r.sent} ${r.sent === 1 ? 'person' : 'people'} (${parts.join(', ')}).`
        : 'Nobody could be reached. Call 112 if you are in danger.');
      const miss = r.not_reached > 0 ? ` ${r.not_reached} could not be reached (no DHARA app and no WhatsApp number, or they replied STOP).` : '';
      setStatus(`${evidenceNotice}${miss}`.trim());
    } catch (e: any) {
      setStatus(`${evidenceNotice}${e?.message || 'The alert could not be sent. Try again, or call 112.'}`);
    } finally { setSending(false); }
  };
  const confirmSend = () => {
    const n = people.length;
    crossAlert(
      'Send silent alert?',
      `Your trusted circle (${n} ${n === 1 ? 'person' : 'people'}) will get it now${coords ? ', with your location for people allowed to see it' : ''}.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Send now', style: 'destructive', onPress: () => { void doSend(); } },
      ],
    );
  };

  const body = `${message}${location ? `\n${location}` : ''}`;
  // The server refuses alerts from guests, so say it here, before they need it.
  const guest = !!user?.is_guest;
  const isRecordingActive = recorderState.isRecording && recordingOwner === 'trigger';

  return (
    <View style={styles.root} testID="silent-alert-screen">
      <ScreenHeader title="Silent alert" subtitle={guest ? undefined : 'One tap tells your trusted circle you need help'} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        <EmergencyWarning />
        {guest ? (
          <>
            <View style={styles.guestCard} testID="alert-guest-card">
              <Text style={styles.guestTitle}>Silent alerts need a free account</Text>
              <Text style={styles.guestTxt}>You are using DHARA as a guest, so an alert cannot be sent from here. Create a free account, then add the people you trust.</Text>
              <GuestAccountButton testID="alert-guest-signup" />
            </View>
            <Pressable testID="alert-guest-call-112" style={(s) => [styles.sendBtn, focusRingStyle(s)]} onPress={async () => setStatus(await openPhone('112'))} accessibilityRole="button" accessibilityLabel="Call 112">
              <Ionicons name="call" size={20} color="#fff" /><Text style={styles.sendTxt}>Call 112</Text>
            </Pressable>
            <Text style={styles.small}>Or send this message yourself</Text>
            <Text testID="silent-alert-message" selectable style={styles.message}>{body}</Text>
          </>
        ) : (
          <>
        <View style={styles.infoBox}>
          <Ionicons name="logo-whatsapp" size={20} color="#1E6B3A" />
          <Text testID="silent-alert-disclosure" style={styles.infoTxt}>Sends an alert to everyone in your trusted circle who accepted: in the DHARA app and on WhatsApp. Nothing is sent until you tap Send. Their phone may make a sound.</Text>
        </View>
        <Text style={styles.small}>What they get</Text>
        <Text testID="silent-alert-message" selectable style={styles.message}>{`${user?.name || 'You'} has sent you a silent alert from DHARA and may need help.${coords ? '\nLocation: shared with people allowed to see it.' : ''}\nPlease try to reach them now. If you cannot reach them and are worried, call 112.`}</Text>
          </>
        )}
        <Pressable testID="alert-add-location" style={(s) => [styles.secondary, styles.rowBtn, focusRingStyle(s)]} disabled={busy} onPress={addLocation} accessibilityRole="button" accessibilityLabel={location ? 'Update location, optional' : 'Add my location, optional'} accessibilityState={{ disabled: busy, busy }}>{busy ? <ActivityIndicator color={c.navy} /> : <><Ionicons name={coords ? 'location' : 'location-outline'} size={18} color={c.navy} /><Text style={styles.label}>{coords ? 'Location added · Update' : 'Add my location (optional)'}</Text></>}</Pressable>
        {(!!location || busy) && <Pressable testID="alert-remove-location" style={(s) => [styles.linkBtn, focusRingStyle(s)]} onPress={() => { request.current++; setBusy(false); setLocation(''); setCoords(null); }} accessibilityRole="button" accessibilityLabel={busy ? 'Continue without location' : 'Remove location'}><Text style={styles.linkTxt}>{busy ? 'Continue without location' : 'Remove location'}</Text></Pressable>}

        {/* Evidence toggle — only shown when EXPO_PUBLIC_SILENT_ALERT_EVIDENCE_V1=true */}
        {SILENT_EVIDENCE_ENABLED && !guest && (
          <View style={styles.toggleCard}>
            <View style={styles.toggleRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.toggleLabel}>Also start Evidence Recording</Text>
                <Text style={styles.toggleSub}>Records audio the moment you prepare an alert — stored privately on this device</Text>
              </View>
              <Switch
                testID="evidence-toggle"
                accessibilityLabel="Also start Evidence Recording"
                value={evidenceEnabled}
                onValueChange={toggleEvidence}
                trackColor={{ false: c.lines, true: c.navy }}
                thumbColor="#fff"
              />
            </View>
            {isRecordingActive && (
              <View style={styles.recordingBadge}>
                <View style={styles.recordingDot} />
                <Text style={styles.recordingText}>Evidence recording is active</Text>
              </View>
            )}
            {evidenceEnabled && !isRecordingActive && (
              <View style={styles.evidenceTip}>
                <Ionicons name="shield-checkmark-outline" size={14} color={c.navy} />
                <Text style={styles.evidenceTipText}>Recording starts when you tap Send silent alert</Text>
              </View>
            )}
          </View>
        )}

        {guest ? null : people.length === 0 ? (
          <View style={styles.emptyCard} testID="alert-no-contacts">
            <Text style={styles.note}>Nobody has accepted your trusted circle invitation yet, so an alert can't reach anyone. Add people in your trusted circle, or copy the message and send it yourself. In danger now? Call 112.</Text>
            <Pressable testID="alert-empty-manage-circle" style={(s) => [styles.button, focusRingStyle(s)]} onPress={() => router.push('/women/trusted-circle')} accessibilityRole="button" accessibilityLabel="Manage circle">
              <Text style={styles.buttonText}>Manage circle</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.peopleCard} testID="alert-people">
            <Text style={styles.small}>Goes to</Text>
            {people.map(p => (
              <View key={p.id} style={styles.personRow} testID={`alert-person-${p.id}`}>
                <Ionicons name={p.invitee_user_id ? 'phone-portrait-outline' : 'logo-whatsapp'} size={16} color={c.navy} />
                <Text style={styles.personName}>{p.contact_name}</Text>
                <Text style={styles.personVia}>{p.invitee_user_id ? (p.whatsapp_on ? 'DHARA app + WhatsApp' : 'DHARA app') : 'WhatsApp'}</Text>
              </View>
            ))}
          </View>
        )}
        {!guest && <Pressable testID="alert-send" disabled={sending || people.length === 0 || !token} style={(s) => [styles.sendBtn, (sending || people.length === 0) && { opacity: 0.5 }, focusRingStyle(s)]} onPress={confirmSend} accessibilityRole="button" accessibilityLabel="Send silent alert" accessibilityState={{ disabled: sending || people.length === 0, busy: sending }}>
          {sending ? <ActivityIndicator color="#fff" /> : <><Ionicons name="paper-plane" size={20} color="#fff" /><Text style={styles.sendTxt}>Send silent alert</Text></>}
        </Pressable>}
        {!!sentNote && (
          <View testID="alert-sent-note" style={styles.sentNote} accessibilityLiveRegion="polite">
            <Ionicons name="checkmark-circle" size={18} color="#fff" />
            <Text style={styles.sentTxt}>{sentNote}</Text>
          </View>
        )}
        <Pressable testID="alert-copy-message" style={(s) => [styles.secondary, focusRingStyle(s)]} onPress={async () => { try { await Clipboard.setStringAsync(body); setStatus('Message copied. No alert has been sent.'); } catch { setStatus('Copy unavailable. Select the message text to copy it.'); } }} accessibilityRole="button" accessibilityLabel="Copy message"><Text style={styles.label}>Copy message</Text></Pressable>
        {!guest && <Pressable testID="alert-manage-circle" style={(s) => [styles.secondary, focusRingStyle(s)]} onPress={() => router.push('/women/trusted-circle')} accessibilityRole="button" accessibilityLabel="Manage trusted circle"><Text style={styles.label}>Manage trusted circle</Text></Pressable>}
        {!!status && <Text testID="silent-alert-status" accessibilityLiveRegion="polite" style={styles.note}>{status}</Text>}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root:    { flex: 1, backgroundColor: c.background },
  content: { padding: 16, gap: 14 },
  infoBox: { flexDirection: 'row', gap: 10, padding: 14, borderRadius: 14, backgroundColor: '#EEF7F0', borderWidth: 1, borderColor: '#CFE6D6' },
  guestCard: { gap: 10, padding: 16, borderRadius: 14, borderWidth: 1, borderColor: c.lines, backgroundColor: c.surface },
  guestTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 16, color: c.ink },
  guestTxt: { fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 20, color: c.ink },
  infoTxt: { flex: 1, fontFamily: theme.fonts.body, fontSize: 13, lineHeight: 19, color: c.ink },
  small: { fontFamily: theme.fonts.bodyBold, fontSize: 12, color: c.muted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: -6 },
  rowBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  linkBtn: { alignSelf: 'center', paddingVertical: 4, paddingHorizontal: 12 },
  linkTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: c.muted, textDecorationLine: 'underline' },
  peopleCard: { gap: 10, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: c.lines, backgroundColor: c.surface },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  personName: { flex: 1, fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.ink },
  personVia: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted },
  sendBtn: { flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', minHeight: 56, borderRadius: 16, backgroundColor: '#C62828' },
  sendTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 16, color: '#fff' },
  sentNote: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#1E6B3A', borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12 },
  sentTxt: { flex: 1, fontFamily: theme.fonts.bodyBold, fontSize: 13.5, color: '#fff' },
  note:    { fontFamily: theme.fonts.body, fontSize: 13, lineHeight: 20, color: c.muted },
  message: { padding: 18, backgroundColor: c.surface, borderRadius: 14, fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 21, color: c.ink },
  button:  { padding: 16, minHeight: 52, borderRadius: 14, backgroundColor: c.navy, alignItems: 'center' },
  buttonText: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.onBrandPrimary },
  secondary:  { padding: 16, minHeight: 52, borderRadius: 14, borderWidth: 1, borderColor: c.lines, backgroundColor: c.surface },
  emptyCard:  { gap: 14 },
  label:      { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.navy },
  // Toggle card
  toggleCard:    { borderRadius: 16, borderWidth: 1, borderColor: c.lines, backgroundColor: c.surface, overflow: 'hidden' },
  toggleRow:     { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  toggleLabel:   { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: c.ink, marginBottom: 3 },
  toggleSub:     { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, lineHeight: 16 },
  recordingBadge: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingBottom: 14 },
  recordingDot:   { width: 8, height: 8, borderRadius: 4, backgroundColor: '#C73236' },
  recordingText:  {
    fontFamily: theme.fonts.bodyBold, fontSize: 12,
    // NF-UI-REV-09: '#C73236' on white measured ~3.76:1 — under 4.5:1.
    // theme.colors.emergencyRed ('#C73236') clears ~5.9:1 on the same bg.
    color: UI_REVISION_V1 ? c.emergencyRed : '#C73236',
  },
  evidenceTip:     { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingHorizontal: 16, paddingBottom: 14 },
  evidenceTipText: { flex: 1, fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, lineHeight: 16 },
  contactRow:       { flexDirection: 'row', alignItems: 'center' },
  evidenceChip:     { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: c.navySoft, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  evidenceChipText: { fontFamily: theme.fonts.bodyBold, fontSize: 12, color: c.navy },
});