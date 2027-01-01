import { formatDateTimeDMY } from '@/src/dateFormat';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView, ActivityIndicator } from 'react-native';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { fetchLiveToken } from '@/src/guardianLiveLink';
import { API_BASE } from '@/src/auth';
import { ScreenHeader } from '@/src/components/dhara/ScreenHeader';
import { AlertLocationMap } from '@/src/components/dhara/AlertLocationMap';
import { theme } from '@/src/theme';
import { useAuth } from '@/src/auth';
import { getAlert, markAlertRead, ackAlert, SafetyAlert, cancelledTimeLabel } from '@/src/trustedCircle/api';

import { openExternal } from '@/src/outbound';
// NF-UI-REV-10 (Group I, DHARA UI Revision v2.2.1): visible keyboard-focus
// ring + missing a11y labels. No alert/ack logic changes.
import { focusRingStyle } from '@/src/a11yFocus';
import { v22SectionLabel } from '@/src/v22SectionLabel';
const c = theme.colors;

const PRIMARY_MSG: Record<string, (owner: string) => string> = {
  missed_checkin:       (n) => `${n} hasn't responded to a scheduled check-in.`,
  help_requested:        (n) => `${n} asked for help during their journey.`,
  silent_alert:          (n) => `${n} sent you a silent alert and may need help. Try to reach them now.`,
  silent_alert_clear:    (n) => `${n} says they are safe. The silent alert was a false alarm. If you are still worried, try to reach them.`,
  journey_started:       (n) => `${n} started a journey and shared it with you.`,
  says_safe:             (n) => `${n} says they are safe. Their journey is still on. If you are still worried, call them.`,
  journey_completed:     (n) => `${n} says they are safe and has ended their journey. DHARA has not confirmed that they reached the destination.`,
  arrival_confirmed:     (n) => `${n} arrived safely at their destination.`,
  location_unavailable:  (n) => `No signal from ${n}'s phone. It may be a weak-signal area.`,
  location_back:         (n) => `${n}'s phone is back online and the live location is updating again.`,
  sharing_ended:         (n) => `${n} has stopped sharing this journey with you.`,
  missing_person:        (n) => `${n} is asking for your help.`,
  journey_status:        (n) => `Update on ${n}'s journey.`,
};

// Journey status as the receiver should read it (the server stores codes).
const STATUS_LABEL: Record<string, string> = {
  in_progress: 'Journey in progress',
  safe: 'Journey ended',
  completed: 'Journey ended',
  revoked: 'Sharing ended',
};
function journeyStatusLabel(status?: string | null): string {
  if (!status) return '—';
  return STATUS_LABEL[status] || status.replace(/_/g, ' ').replace(/^./, (ch) => ch.toUpperCase());
}

export default function AlertDetail() {
  const router = useRouter();
  const { id, live } = useLocalSearchParams<{ id: string; live?: string }>();
  const { token } = useAuth();
  const [alert, setAlert] = useState<SafetyAlert | null>(null);
  const [loading, setLoading] = useState(true);
  const [ackFailed, setAckFailed] = useState(false);
  const [acking, setAcking] = useState(false);
  const [openingLive, setOpeningLive] = useState(false);

  // 19 Dec 2026 (Callistus): open the same live page as the WhatsApp link
  // (map, moving dot, route, status). Falls back to the app's own screen.
  const openLive = useCallback(async (jt: string) => {
    setOpeningLive(true);
    const t = token ? await fetchLiveToken(API_BASE, token, jt) : null;
    setOpeningLive(false);
    router.push((t ? `/guardian/live/${t}` : `/guardian/${jt}`) as any);
  }, [token, router]);

  // Tapped from a notification (?live=1): go straight to the live page.
  const autoLiveDone = useRef(false);
  useEffect(() => {
    if (live !== '1' || autoLiveDone.current || !alert?.journey_token || alert.access_revoked) return;
    autoLiveDone.current = true;
    void openLive(alert.journey_token);
  }, [live, alert, openLive]);

  useEffect(() => {
    (async () => {
      if (!token || !id) return;
      const a = await getAlert(token, id);
      setAlert(a);
      setLoading(false);
      if (a) await markAlertRead(token, id);
      // A missing person has a page of its own, the same one the email opens.
      if (a?.missing_key) router.replace(`/missing-alert?k=${a.missing_key}`);
    })();
  }, [token, id, router]);

  if (loading || alert?.missing_key) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: c.background }} edges={['bottom']}>
        <ScreenHeader title="Journey safety alert" />
        <View style={styles.center}><ActivityIndicator color={c.navy} /></View>
      </SafeAreaView>
    );
  }
  if (!alert) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: c.background }} edges={['bottom']}>
        <ScreenHeader title="Journey safety alert" />
        <View style={styles.center}><Text style={styles.hint}>This alert could not be found.</Text></View>
      </SafeAreaView>
    );
  }

  const perms: Partial<NonNullable<SafetyAlert['permissions']>> = alert.permissions || {};
  const loc = alert.payload?.last_location;
  const revoked = alert.access_revoked;
  const locationShared = !revoked && perms.temp_location && loc && loc.area;

  async function onCall() {
    const phone = (alert as any).owner_phone;
    if (phone) openExternal(`tel:${phone}`);
  }
  async function onMessage() {
    const phone = (alert as any).owner_phone;
    if (phone) openExternal(`sms:${phone}`);
  }
  function onOpenMaps() {
    if (!loc?.lat || !loc?.lng) return;
    openExternal(`https://maps.google.com/?q=${loc.lat},${loc.lng}`);
  }
  async function onAck() {
    if (!token) return;
    setAcking(true); setAckFailed(false);
    try { await ackAlert(token, id as string); setAlert(alert && { ...alert, state: 'ACKNOWLEDGED', acknowledged_at: new Date().toISOString() }); }
    catch { setAckFailed(true); } finally { setAcking(false); }
  }

  const msgFn = PRIMARY_MSG[alert.type] || PRIMARY_MSG.journey_status;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }} edges={['bottom']}>
      <ScreenHeader title="Journey safety alert" />
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <View style={[styles.banner, URGENT_SET.has(alert.type) && !alert.cancelled_at ? styles.bannerUrgent : styles.bannerNeutral]} testID={alert.cancelled_at ? 'alert-banner-cancelled' : 'alert-banner'}>
          <Text style={styles.bannerTitle}>{alert.cancelled_at ? `${alert.title} (cancelled)` : alert.title}</Text>
          <Text style={styles.bannerBody}>{alert.cancelled_at ? `${alert.owner_name} sent you a silent alert earlier.` : msgFn(alert.owner_name)}</Text>
        </View>

        {/* 18 Dec 2026 voice safety: she tapped "I'm safe" after this alert. */}
        {!!alert.cancelled_at && (
          <View style={styles.noteBox} testID="alert-cancelled-note">
            <Ionicons name="shield-checkmark-outline" size={16} color={c.navy} />
            <Text style={styles.noteTxt}>Cancelled: {alert.owner_name} said they are safe at {cancelledTimeLabel(alert.cancelled_at)}. If you are still worried, try to reach them.</Text>
          </View>
        )}

        {/* 17 Dec 2026 (Callistus): the live map must be one tap away on
            EVERY journey alert, not only when the alert itself carried a
            location (journey_started has none yet). The server only sends
            journey_token while this person may see live location on an open
            journey, so its presence is the gate. */}
        {!!alert.journey_token && !revoked && (
          <Pressable
            onPress={() => { if (!openingLive) void openLive(alert.journey_token!); }}
            style={(s) => [styles.liveBtn, { marginTop: 0, marginBottom: 12 }, focusRingStyle(s)]}
            testID="alert-see-live"
            accessibilityRole="button"
            accessibilityLabel={`See ${alert.owner_name}'s live location`}
          >
            <Ionicons name="navigate" size={16} color="#fff" />
            <Text style={styles.liveBtnTxt}>{openingLive ? 'Opening live map…' : 'See live location on the map'}</Text>
          </Pressable>
        )}

        {alert.type === 'missed_checkin' && (
          <View style={styles.noteBox}>
            <Ionicons name="information-circle-outline" size={16} color={c.navy} />
            <Text style={styles.noteTxt}>This doesn't necessarily mean the person is in danger. You can try contacting them.</Text>
          </View>
        )}

        <View style={styles.card}>
          <Text style={styles.cardLabel}>Journey status</Text>
          <Text style={styles.cardVal}>{revoked ? 'No longer shared with you' : journeyStatusLabel(alert.payload?.journey_status)}</Text>
          {!!alert.payload?.destination && !revoked && (
            <>
              <Text style={styles.cardLabel}>Destination</Text>
              <Text style={styles.cardVal}>{alert.payload.destination}</Text>
            </>
          )}
          <Text style={styles.cardLabel}>Last update</Text>
          <Text style={styles.cardVal}>{formatDateTimeDMY(alert.created_at)}</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardLabel}>Location</Text>
          {revoked ? (
            <Text style={styles.cardVal}>Location sharing has ended.</Text>
          ) : locationShared ? (
            <>
              <Text style={styles.cardVal}>{loc.area}</Text>
              <Text style={styles.hint}>Last known location — not necessarily current. Accuracy: {loc.accuracy || 'unknown'} · {loc.age_minutes != null ? `${loc.age_minutes} min ago` : ''}</Text>
              {!!(loc.lat && loc.lng) && (
                <AlertLocationMap lat={loc.lat} lng={loc.lng} accuracyMeters={loc.accuracy} />
              )}
              {!!(loc.lat && loc.lng) && (
                <Pressable onPress={onOpenMaps} style={(s) => [styles.linkRow, focusRingStyle(s)]} testID="alert-open-maps" hitSlop={10} accessibilityRole="button" accessibilityLabel="Open in Maps">
                  <Ionicons name="map-outline" size={16} color={c.navy} />
                  <Text style={styles.linkTxt}>Open in Maps</Text>
                </Pressable>
              )}
            </>
          ) : alert.payload && Object.keys(alert.payload).length ? (
            <Text style={styles.cardVal}>Location not shared — only journey status was authorized.</Text>
          ) : (
            <Text style={styles.cardVal}>Location temporarily unavailable.</Text>
          )}
        </View>

        <View style={styles.actionsCol}>
          <Pressable style={(s) => [styles.actionBtn, focusRingStyle(s)]} onPress={onCall} disabled={!(alert as any).owner_phone} testID="alert-call" accessibilityRole="button" accessibilityLabel={`Call ${alert.owner_name}`} accessibilityState={{ disabled: !(alert as any).owner_phone }}>
            <Ionicons name="call-outline" size={18} color="#fff" />
            <Text style={styles.actionBtnTxt}>Call {alert.owner_name}</Text>
          </Pressable>
          <Pressable style={(s) => [styles.actionBtnSecondary, focusRingStyle(s)]} onPress={onMessage} disabled={!(alert as any).owner_phone} testID="alert-message" accessibilityRole="button" accessibilityLabel="Send message" accessibilityState={{ disabled: !(alert as any).owner_phone }}>
            <Ionicons name="chatbubble-outline" size={18} color={c.navy} />
            <Text style={styles.actionBtnSecondaryTxt}>Send message</Text>
          </Pressable>
          <Pressable style={(s) => [styles.actionBtnSecondary, focusRingStyle(s)]} onPress={onAck} disabled={acking || !!alert.acknowledged_at} testID="alert-ack" accessibilityRole="button" accessibilityLabel={alert.acknowledged_at ? 'Acknowledged' : 'Acknowledge alert'} accessibilityState={{ disabled: acking || !!alert.acknowledged_at, busy: acking }}>
            <Ionicons name="checkmark-done-outline" size={18} color={c.navy} />
            <Text style={styles.actionBtnSecondaryTxt}>{alert.acknowledged_at ? 'Acknowledged' : 'Acknowledge alert'}</Text>
          </Pressable>
          {ackFailed && <Text testID="alert-ack-failed" accessibilityLiveRegion="polite" style={styles.disclaimer}>Could not save. Please try again.</Text>}
          <Text style={styles.disclaimer}>Acknowledging only records that you saw this — it doesn't confirm {alert.owner_name} is safe.</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const URGENT_SET = new Set(['missed_checkin', 'help_requested', 'silent_alert', 'location_unavailable']);

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  hint: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, marginTop: 6, lineHeight: 17 },
  banner: { borderRadius: 16, padding: 16, marginBottom: 16 },
  bannerUrgent: { backgroundColor: '#FFF0F0' },
  bannerNeutral: { backgroundColor: c.surfaceSecondary },
  bannerTitle: { fontFamily: theme.fonts.displayBold, fontSize: 16, color: c.navy, marginBottom: 4 },
  bannerBody: { fontFamily: theme.fonts.bodyMedium, fontSize: 13, color: c.ink },
  noteBox: { flexDirection: 'row', gap: 8, backgroundColor: c.surfaceSecondary, borderRadius: 12, padding: 12, marginBottom: 16 },
  noteTxt: { flex: 1, fontFamily: theme.fonts.body, fontSize: 12, color: c.navy, lineHeight: 17 },
  card: { backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: c.border, padding: 16, marginBottom: 14 },
  cardLabel: v22SectionLabel({ fontFamily: theme.fonts.bodySemiBold, fontSize: 12, color: c.muted, marginTop: 8, textTransform: 'uppercase', letterSpacing: 0.4 }),
  cardVal: { fontFamily: theme.fonts.bodyMedium, fontSize: 13, color: c.ink, marginTop: 2 },
  liveBtn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: c.navy, borderRadius: 999, minHeight: 44, marginTop: 12 },
  liveBtnTxt: { color: '#fff', fontFamily: theme.fonts.bodyBold, fontSize: 13 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  linkTxt: { fontFamily: theme.fonts.bodySemiBold, fontSize: 12, color: c.navy },
  actionsCol: { gap: 10, marginTop: 4 },
  actionBtn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: c.navy, borderRadius: 999, minHeight: 48 },
  actionBtnTxt: { color: '#fff', fontFamily: theme.fonts.bodyBold, fontSize: 13 },
  actionBtnSecondary: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surfaceSecondary, borderRadius: 999, minHeight: 48 },
  actionBtnSecondaryTxt: { color: c.navy, fontFamily: theme.fonts.bodySemiBold, fontSize: 13 },
  disclaimer: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, textAlign: 'center', marginTop: 4, lineHeight: 15 },
});
