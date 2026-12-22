/**
 * Family Journey — journey in progress.
 * Route: /family-journey/active
 *
 * 16 Dec 2026 (Callistus): the journey runs on DHARA's server, which tells
 * the chosen people by app notification, WhatsApp or email (no SMS):
 *   "I've arrived" -> arrival, "Ask for help" -> help, and the server's own
 *   timer sends "missed a check-in" if she does not check in on time (she
 *   gets a reminder 5 minutes before). "Check in now" restarts that timer.
 * Stop ends it without telling anyone.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, ActivityIndicator, AppState } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { useAuth } from '@/src/auth';
import { JourneyHeader, JourneyHelpRow, PhaseBadge, ConfirmSheet, FamilyJourneyOff, fjStyles } from '@/src/familyJourney/ui';
import { isLocalOnly, loadJourney, saveJourney, nextCheckinDueAt, withEvent, endedJourney, useFamilyJourneyEnabled, type Journey } from '@/src/familyJourney/store';
import { modeNote, type PreviewMode } from '@/src/familyJourney/previewCopy';
import { alreadyClosed, serverArrived, serverCheckIn, serverHelp, serverStop } from '@/src/familyJourney/server';
import { clearOngoing, ctxFromJourney, showOngoing, onFamilyNotificationTap } from '@/src/familyJourney/ongoing';
// NF-UI-REV-07 (Group G, DHARA UI Revision v2.2.1): visible keyboard-focus
// ring + missing a11y labels only.
import { focusRingStyle } from '@/src/a11yFocus';

const c = theme.colors;

function clockLabel(ts: number) {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return '';
  }
}

function names(list: { name: string }[]) {
  const n = list.map(x => x.name.split(' ')[0]);
  return n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}` : n[0] || '';
}

export default function ActiveJourney() {
  const router = useRouter();
  const { token, user } = useAuth();

  const [journey, setJourney] = useState<Journey | null>(null);
  const [now, setNow] = useState(Date.now());
  const [askHelp, setAskHelp] = useState(false);
  const [askStop, setAskStop] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const { enabled, loaded: switchLoaded } = useFamilyJourneyEnabled();

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      loadJourney().then(j => { if (alive) setJourney(j); });
      // Taps on the pinned notification change the journey while the app is
      // in the background: read it again when the app comes back.
      const sub = AppState.addEventListener('change', st => {
        if (st === 'active') loadJourney().then(j => { if (alive) setJourney(j); });
      });
      const off = onFamilyNotificationTap(() => { loadJourney().then(j => { if (alive) setJourney(j); }); });
      return () => { alive = false; sub.remove(); off(); };
    }, []),
  );

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  const persist = async (patch: Partial<Journey>, event?: Parameters<typeof withEvent>[1]) => {
    if (!journey) return;
    let next = { ...journey, ...patch };
    if (event) next = withEvent(next, event);
    setJourney(next);
    await saveJourney(next);
  };

  // A finished trip (here, or from the pinned notification) shows its summary.
  const finished = !!journey && (journey.status === 'ended' || (journey.status === 'active' && !!journey.arrivedAt));
  useEffect(() => {
    if (finished) router.replace('/family-journey/finished');
  }, [finished, router]);

  // Note a missed check-in once, for the trip summary.
  useEffect(() => {
    if (!journey || journey.status !== 'active' || journey.arrivedAt || !journey.serverToken) return;
    const due = journey.serverDeadline ? Date.parse(journey.serverDeadline) : NaN;
    if (Number.isNaN(due) || now <= due) return;
    if ((journey.events ?? []).some(e => e.kind === 'missed' && e.t === due)) return;
    const next = withEvent(journey, 'missed', due);
    setJourney(next);
    saveJourney(next).catch(() => {});
  }, [journey, now]);

  const finishTrip = async (reason: 'arrived' | 'stopped') => {
    if (!journey) return;
    const next = endedJourney(journey, reason);
    setJourney(next);
    await saveJourney(next);
    clearOngoing().catch(() => {});
  };

  if (switchLoaded && !enabled) return <FamilyJourneyOff />;

  if (finished) return <View style={fjStyles.root} testID="fj-active-screen" />;

  if (!journey || journey.status !== 'active') {
    return (
      <View style={fjStyles.root} testID="fj-active-screen">
        <JourneyHeader title="Journey" />
        <ScrollView contentContainerStyle={fjStyles.body}>
          <Text style={fjStyles.empty}>No journey is running right now.</Text>
          <Pressable style={(s) => [fjStyles.primary, focusRingStyle(s)]} onPress={() => router.replace('/family-journey')} testID="fj-active-home" accessibilityRole="button" accessibilityLabel="Back to Family Journey">
            <Text style={fjStyles.primaryTxt}>Back to Family Journey</Text>
          </Pressable>
          <JourneyHelpRow />
        </ScrollView>
      </View>
    );
  }

  const live = !!(journey.serverToken && token);
  const serverDue = journey.serverDeadline ? Date.parse(journey.serverDeadline) : NaN;
  const dueAt = live && !journey.arrivedAt && !Number.isNaN(serverDue) ? serverDue : nextCheckinDueAt(journey);
  const overdue = dueAt != null && now > dueAt;
  const contactsFor = (mode: PreviewMode) => journey.contacts.filter(ct => ct[mode]);

  /** Runs one server action; a failure is said plainly, never hidden. */
  const run = async (key: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(key); setErr(''); setNote('');
    try { await fn(); }
    catch (e: any) { setErr(`${e?.message || 'Could not reach DHARA'}. Please try again.`); }
    finally { setBusy(null); }
  };

  const checkIn = () => run('checkin', async () => {
    if (live) {
      const r: any = await serverCheckIn(token!, journey.serverToken!, journey);
      await persist({ lastCheckinAt: Date.now(), serverDeadline: r?.expected_checkin_at ?? journey.serverDeadline }, 'checkin');
      const ctx = ctxFromJourney(user?.id, { ...journey, serverDeadline: r?.expected_checkin_at ?? journey.serverDeadline });
      if (ctx) showOngoing(ctx, '\u2713 Checked in').catch(() => {});
    } else {
      await persist({ lastCheckinAt: Date.now() }, 'checkin');
    }
    setNote('Checked in. Thank you.');
  });

  const arrived = () => run('arrived', async () => {
    if (live) {
      try { await serverArrived(token!, journey.serverToken!); }
      catch (e) { if (!alreadyClosed(e)) throw e; }   // already closed: just finish here
    }
    await finishTrip('arrived');   // the Trip finished screen opens next
  });

  const help = () => run('help', async () => {
    if (live) await serverHelp(token!, journey.serverToken!);
    await persist({ helpRequestedAt: Date.now() }, 'help');
    const told = contactsFor('helpRequest');
    setNote(live && told.length ? `${names(told)} ${told.length > 1 ? 'are' : 'is'} being told now that you asked for help.` : 'Nobody has help requests switched on. For an emergency use Emergency help below.');
  });

  return (
    <View style={fjStyles.root} testID="fj-active-screen">
      <JourneyHeader title="Journey in progress" subtitle={journey.destination || 'Your journey'} />
      <ScrollView contentContainerStyle={fjStyles.body} showsVerticalScrollIndicator={false}>
        <View style={fjStyles.card}>
          <View style={fjStyles.pill}><Text style={fjStyles.pillTxt}>{live ? 'LIVE: DHARA WILL TELL YOUR FAMILY' : 'ON THIS PHONE ONLY'}</Text></View>
          <Text style={fjStyles.cardTitle}>{journey.destination || 'Your journey'}</Text>
          {journey.departAt ? <Text style={fjStyles.cardSub}>Leaving around {journey.departAt}</Text> : null}
          {journey.arriveAt ? <Text style={fjStyles.cardSub}>Expected arrival {journey.arriveAt}</Text> : null}
          {journey.returnAt ? <Text style={fjStyles.cardSub}>Expected back {journey.returnAt}</Text> : null}
          {journey.arrivedAt ? (
            <Text style={styles.calmOk}>You marked that you arrived at {clockLabel(journey.arrivedAt)}.</Text>
          ) : journey.lastCheckinAt ? (
            <Text style={fjStyles.cardSub}>Last check-in {clockLabel(journey.lastCheckinAt)}</Text>
          ) : null}
          {live ? <PhaseBadge testID="fj-active-badge" /> : null}
        </View>

        {note ? <View style={styles.noteBox} testID="fj-active-note"><Text style={styles.noteTxt}>{note}</Text></View> : null}
        {err ? <Text style={styles.err} testID="fj-active-error">{err}</Text> : null}

        {dueAt != null && !journey.arrivedAt ? (
          <View style={[fjStyles.card, overdue && styles.calmCard]} testID="fj-checkin-card">
            <Text style={fjStyles.cardTitle}>
              {overdue ? 'Check-in missed' : `Next check-in by ${clockLabel(dueAt)}`}
            </Text>
            <Text style={fjStyles.cardSub}>
              {live && contactsFor('missedCheckin').length > 0
                ? (overdue
                  ? `${names(contactsFor('missedCheckin'))} ${contactsFor('missedCheckin').length > 1 ? 'have' : 'has'} been told you missed a check-in. Check in now to restart the timer.`
                  : `If you don't check in by then, ${names(contactsFor('missedCheckin'))} will be told. You get a reminder 5 minutes before.`)
                : 'A reminder for you only. Nobody is told if you miss it.'}
            </Text>
          </View>
        ) : null}

        <View style={fjStyles.card}>
          <Text style={fjStyles.cardTitle}>Journey controls</Text>
          <Pressable style={(s) => [fjStyles.primary, { marginTop: 6 }, focusRingStyle(s)]} onPress={checkIn} disabled={!!busy} testID="fj-checkin-now" accessibilityRole="button" accessibilityLabel="Check in now">
            {busy === 'checkin' ? <ActivityIndicator color="#fff" /> : <Text style={fjStyles.primaryTxt}>Check in now</Text>}
          </Pressable>
          <Pressable style={(s) => [fjStyles.secondary, focusRingStyle(s)]} onPress={arrived} disabled={!!busy || !!journey.arrivedAt} testID="fj-arrived" accessibilityRole="button" accessibilityLabel="I've arrived">
            <Ionicons name="flag-outline" size={16} color={c.navy} />
            <Text style={fjStyles.secondaryTxt}>{journey.arrivedAt ? 'Arrived' : 'I\u2019ve arrived'}</Text>
          </Pressable>
          <Pressable style={(s) => [fjStyles.secondary, focusRingStyle(s)]} onPress={() => router.push('/family-journey/preview')} testID="fj-open-previews" accessibilityRole="button" accessibilityLabel="See what each person gets">
            <Ionicons name="eye-outline" size={16} color={c.navy} />
            <Text style={fjStyles.secondaryTxt}>See what each person gets</Text>
          </Pressable>
          <Pressable style={(s) => [fjStyles.secondary, focusRingStyle(s)]} onPress={() => setAskStop(true)} testID="fj-stop" accessibilityRole="button" accessibilityLabel="Stop journey">
            <Ionicons name="stop-circle-outline" size={16} color={c.navy} />
            <Text style={fjStyles.secondaryTxt}>Stop journey</Text>
          </Pressable>
        </View>

        {/* Help request: deliberate, never automatic. */}
        <View style={fjStyles.card}>
          <Text style={fjStyles.cardTitle}>Ask your family for help</Text>
          <Text style={fjStyles.cardSub}>{modeNote('helpRequest')}</Text>
          <Pressable style={(s) => [fjStyles.secondary, focusRingStyle(s)]} onPress={() => setAskHelp(true)} disabled={!!busy} testID="fj-help-request" accessibilityRole="button" accessibilityLabel="Ask for help">
            <Ionicons name="hand-left-outline" size={16} color={c.navy} />
            <Text style={fjStyles.secondaryTxt}>Ask for help</Text>
          </Pressable>
          {journey.helpRequestedAt ? (
            <Text style={fjStyles.cardSub}>You asked for help at {clockLabel(journey.helpRequestedAt)}.</Text>
          ) : null}
          <Text style={fjStyles.empty}>For an emergency, use Emergency help below.</Text>
        </View>

        <View style={fjStyles.card}>
          <Text style={fjStyles.cardTitle}>On this journey</Text>
          {journey.contacts.length === 0 ? (
            <Text style={fjStyles.cardSub}>Nobody is on this journey. Nothing is sent to anyone.</Text>
          ) : (
            journey.contacts.map(ct => (
              <Text key={ct.id} style={fjStyles.cardSub} testID={`fj-active-contact-${ct.id}`}>
                {ct.name}: {isLocalOnly(ct)
                  ? 'hears nothing'
                  : [ct.arrival && 'arrival', ct.missedCheckin && 'missed check-in', ct.helpRequest && 'help request']
                      .filter(Boolean).join(', ')}
              </Text>
            ))
          )}
          {!live && journey.contacts.some(ct => !isLocalOnly(ct)) ? (
            <Text style={fjStyles.empty}>This journey was started on this phone only, so nobody is told.</Text>
          ) : null}
        </View>

        <JourneyHelpRow />
      </ScrollView>

      <ConfirmSheet
        visible={askHelp}
        title="Ask for help?"
        body={
          live && contactsFor('helpRequest').length > 0
            ? `DHARA will tell ${names(contactsFor('helpRequest'))} right away by app notification, WhatsApp or email.`
            : 'Nobody has help requests switched on for this journey. For an emergency use Emergency help instead.'
        }
        confirmLabel="Ask for help"
        badge="none"
        onConfirm={() => { setAskHelp(false); help(); }}
        onCancel={() => setAskHelp(false)}
        testID="fj-help-confirm"
      />

      <ConfirmSheet
        visible={askStop}
        title="Stop this journey?"
        body="The trip ends now. Nobody is messaged about this, and no more check-ins or alerts are sent."
        confirmLabel="Stop journey"
        badge="none"
        onConfirm={async () => {
          setAskStop(false);
          if (live) { try { await serverStop(token!, journey.serverToken!); } catch { /* the server closes it on its own later */ } }
          await finishTrip('stopped');   // the Trip finished screen opens next
        }}
        onCancel={() => setAskStop(false)}
        testID="fj-stop-confirm"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  noteBox: { backgroundColor: '#E8F5EE', borderRadius: 12, padding: 12 },
  noteTxt: { fontFamily: theme.fonts.body, fontSize: 13, color: '#1E5E3A' },
  err: { fontFamily: theme.fonts.body, fontSize: 13, color: '#B42318' },
  calmCard: { backgroundColor: c.surfaceSecondary, borderColor: c.borderStrong },
  calmOk: { fontFamily: theme.fonts.bodySemiBold, fontSize: 12, color: c.success },
});
