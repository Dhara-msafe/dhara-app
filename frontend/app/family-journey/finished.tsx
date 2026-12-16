/**
 * Family Journey — Trip finished (16 Dec 2026, Callistus approved design).
 * Route: /family-journey/finished
 *
 * Shown after "I've arrived" or "Stop" (in the app or from the pinned
 * notification). Three looks: arrived, stopped, and "something happened"
 * (a missed check-in or a help request during the trip). The summary stays
 * on the phone until she taps Done; nothing here is sent anywhere.
 */
import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { useAuth } from '@/src/auth';
import { JourneyHeader, JourneyHelpRow, fjStyles } from '@/src/familyJourney/ui';
import {
  clearJourney, emptyJourney, isLocalOnly, loadJourney, saveJourney,
  type Journey, type JourneyContact, type TripEventKind,
} from '@/src/familyJourney/store';
import { loadPickableContacts, type PickableContact } from '@/src/familyJourney/contacts';
import { parseWheelTime } from '@/src/familyJourney/TimeWheelPicker';
import { openExternal } from '@/src/outbound';
import { focusRingStyle } from '@/src/a11yFocus';

const c = theme.colors;
const GREEN = '#16a34a';
const RED = '#9b2414';

const clock = (ts: number | null | undefined) => {
  if (ts == null) return '';
  try { return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch { return ''; }
};
const first = (n: string) => (n || '').trim().split(/\s+/)[0] || n;
const joinNames = (list: string[]) =>
  list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0] || '';

function duration(ms: number): string {
  const mins = Math.max(1, Math.round(ms / 60000));
  const h = Math.floor(mins / 60); const m = mins % 60;
  return h ? `${h} hr${m ? ` ${m} min` : ''}` : `${m} min`;
}

/** "On time" / "12 min late" against the planned arrival clock time. */
function punctuality(arrivedAt: number, arriveAt: string): string | null {
  const plan = parseWheelTime(arriveAt);
  if (!plan) return null;
  const d = new Date(arrivedAt);
  const got = d.getHours() * 60 + d.getMinutes();
  const want = ((plan.hour % 12) + (plan.pm ? 12 : 0)) * 60 + plan.minute;
  let late = got - want;
  if (late < -720) late += 1440;
  if (late > 720) late -= 1440;
  if (Math.abs(late) > 180) return null;   // planned for another time of day: skip it
  return late <= 5 ? 'On time' : `${duration(late * 60000)} late`;
}

const MODE_OF: Partial<Record<TripEventKind, 'arrival' | 'missedCheckin' | 'helpRequest'>> = {
  arrived: 'arrival', missed: 'missedCheckin', help: 'helpRequest',
};

export default function TripFinished() {
  const router = useRouter();
  const { token } = useAuth();
  const [journey, setJourney] = useState<Journey | null | undefined>(undefined);
  const [people, setPeople] = useState<PickableContact[]>([]);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      loadJourney().then(j => { if (alive) setJourney(j); });
      loadPickableContacts(token).then(p => { if (alive) setPeople(p); }).catch(() => {});
      return () => { alive = false; };
    }, [token]),
  );

  const goHome = () => { try { router.dismissTo('/family-journey'); } catch { router.replace('/family-journey'); } };
  const done = async () => { await clearJourney(); goHome(); };

  if (journey === undefined) return <View style={fjStyles.root} testID="fj-finished-screen" />;
  const ended = journey && (journey.status === 'ended' || (journey.status === 'active' && journey.arrivedAt));
  if (!journey || !ended) {
    return (
      <View style={fjStyles.root} testID="fj-finished-screen">
        <JourneyHeader title="Trip finished" />
        <ScrollView contentContainerStyle={fjStyles.body}>
          <Text style={fjStyles.empty}>There is no finished trip to show.</Text>
          <Pressable style={(s) => [fjStyles.primary, focusRingStyle(s)]} onPress={goHome} testID="fj-finished-home" accessibilityRole="button" accessibilityLabel="Back to Family Journey">
            <Text style={fjStyles.primaryTxt}>Back to Family Journey</Text>
          </Pressable>
        </ScrollView>
      </View>
    );
  }

  const stopped = journey.endReason === 'stopped';
  const endAt = journey.endedAt ?? journey.arrivedAt ?? Date.now();
  const live = !!journey.serverToken;
  const place = journey.destination || 'your place';
  const linkOf = (ct: JourneyContact) =>
    people.find(p => p.id === ct.id) || people.find(p => !!ct.linkId && p.linkId === ct.linkId);
  const reachable = (ct: JourneyContact) => live && linkOf(ct)?.linkState === 'accepted';
  /** First names of those who were really told about this kind of event. */
  const toldFor = (kind: TripEventKind) => {
    const mode = MODE_OF[kind];
    if (!mode) return [];
    return journey.contacts.filter(ct => ct[mode] && reachable(ct)).map(ct => first(ct.name));
  };

  const events = [...(journey.events ?? [])].sort((a, b) => a.t - b.t);
  if (!events.some(e => e.kind === 'arrived' || e.kind === 'stopped')) {
    events.push({ t: endAt, kind: stopped ? 'stopped' : 'arrived' });
  }
  const checkins = events.filter(e => e.kind === 'checkin').length;
  const troubled = events.some(e => e.kind === 'missed' || e.kind === 'help');
  const toldInTrouble = journey.contacts.filter(ct =>
    reachable(ct) && ((ct.missedCheckin && events.some(e => e.kind === 'missed')) || (ct.helpRequest && events.some(e => e.kind === 'help'))));
  const onTime = !stopped && journey.arriveAt ? punctuality(endAt, journey.arriveAt) : null;

  const LABEL: Record<TripEventKind, string> = {
    checkin: 'Checked in', missed: 'Missed check-in', help: 'Asked for help', arrived: 'Arrived', stopped: 'Stopped',
  };

  const planBack = async () => {
    const back: Journey = {
      ...emptyJourney(),
      contacts: journey.contacts,
      checkinMins: journey.checkinMins,
      arriveAt: journey.returnAt,
    };
    await saveJourney(back);
    router.replace('/family-journey/new');
  };
  const planNew = async () => { await clearJourney(); router.replace('/family-journey/new'); };

  return (
    <View style={fjStyles.root} testID="fj-finished-screen">
      <JourneyHeader title={stopped ? 'Trip stopped' : 'Trip finished'} />
      <ScrollView contentContainerStyle={fjStyles.body} showsVerticalScrollIndicator={false}>
        {/* Big result */}
        <View style={[fjStyles.card, styles.hero, stopped ? styles.heroGrey : styles.heroGreen]} testID={stopped ? 'fj-finished-stopped' : 'fj-finished-arrived'}>
          <View style={[styles.bigIcon, { backgroundColor: stopped ? c.onSurfaceSecondary : GREEN }]}>
            <Ionicons name={stopped ? 'stop' : 'checkmark'} size={stopped ? 28 : 38} color="#fff" />
          </View>
          <Text style={styles.heroTitle}>{stopped ? `Trip to ${place} stopped` : `You reached ${place}`}</Text>
          <Text style={styles.heroSub}>{stopped ? `Stopped at ${clock(endAt)}` : `Arrived at ${clock(endAt)}`}</Text>
          {!stopped && journey.startedAt ? (
            <View style={styles.stats}>
              <View style={styles.stat}><Text style={styles.statNum}>{duration(endAt - journey.startedAt)}</Text><Text style={styles.statLbl}>trip time</Text></View>
              <View style={styles.stat}><Text style={styles.statNum}>{checkins}</Text><Text style={styles.statLbl}>{checkins === 1 ? 'check-in' : 'check-ins'}</Text></View>
              {onTime ? <View style={styles.stat}><Text style={styles.statNum}>{onTime}</Text><Text style={styles.statLbl}>vs {journey.arriveAt}</Text></View> : null}
            </View>
          ) : null}
        </View>

        {/* Who was told */}
        {stopped && !troubled ? (
          <View style={fjStyles.card}>
            <Text style={styles.cardTitle}>Who was told</Text>
            <Text style={fjStyles.cardSub}>Nobody. A stopped trip is never announced, and no more check-ins or alerts will be sent.</Text>
          </View>
        ) : !troubled ? (
          <View style={fjStyles.card} testID="fj-finished-told">
            <Text style={styles.cardTitle}>Who was told</Text>
            {journey.contacts.length === 0 ? (
              <Text style={fjStyles.cardSub}>Nobody was on this trip, so nobody was told.</Text>
            ) : journey.contacts.map(ct => {
              const told = ct.arrival && reachable(ct);
              const why = told ? `Arrival message · ${clock(endAt)}`
                : isLocalOnly(ct) || !ct.arrival ? 'Arrival message was switched off'
                : linkOf(ct)?.linkState === 'pending' ? 'Hasn’t tapped OK yet'
                : !live ? 'Trip ran on this phone only'
                : 'DHARA can’t reach them yet';
              return (
                <View key={ct.id} style={styles.person}>
                  <View style={styles.avatar}><Text style={styles.avatarTxt}>{first(ct.name).charAt(0).toUpperCase()}</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.pName}>{ct.name}</Text>
                    <Text style={fjStyles.cardSub}>{why}</Text>
                  </View>
                  <View style={[styles.badge, { backgroundColor: told ? c.successSoft : c.surfaceSecondary }]}>
                    <Text style={[styles.badgeTxt, { color: told ? '#1E5E3A' : c.onSurfaceSecondary }]}>{told ? '✓ Told' : 'Not told'}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        ) : null}

        {/* The trip, start to end */}
        <View style={[fjStyles.card, troubled && styles.troubleCard]} testID="fj-finished-timeline">
          <Text style={styles.cardTitle}>{troubled ? 'During this trip' : 'Your trip'}</Text>
          <View style={styles.tl}>
            <View pointerEvents="none" style={styles.tlLine} />
            {journey.startedAt ? (
              <View style={styles.tlRow}><View style={styles.tlDot} /><Text style={styles.tlTxt}>Started</Text><Text style={styles.tlTime}>{clock(journey.startedAt)}</Text></View>
            ) : null}
            {events.map((e, i) => {
              const told = toldFor(e.kind);
              const bad = e.kind === 'missed' || e.kind === 'help';
              const good = e.kind === 'arrived';
              return (
                <View key={`${e.kind}-${e.t}-${i}`} style={styles.tlRow}>
                  <View style={[styles.tlDot, good && { borderColor: GREEN }, bad && { borderColor: RED }]} />
                  <Text style={[styles.tlTxt, bad && { color: RED }]}>
                    {LABEL[e.kind]}{told.length ? ` · ${joinNames(told)} told` : ''}
                  </Text>
                  <Text style={styles.tlTime}>{clock(e.t)}</Text>
                </View>
              );
            })}
          </View>
        </View>

        {/* Something happened: let them know she is fine */}
        {troubled && toldInTrouble.length ? (
          <View style={fjStyles.card} testID="fj-finished-call">
            <Text style={styles.cardTitle}>Let {joinNames(toldInTrouble.map(ct => first(ct.name)))} know you&rsquo;re fine</Text>
            <Text style={fjStyles.cardSub}>
              They were told something was wrong during this trip. A quick call stops them worrying.
            </Text>
            {toldInTrouble.map(ct => (
              <Pressable key={ct.id} style={(s) => [fjStyles.primary, { flexDirection: 'row', gap: 8, marginTop: 6 }, focusRingStyle(s)]} onPress={() => void openExternal(`tel:${ct.phone}`)} testID={`fj-finished-call-${ct.id}`} accessibilityRole="button" accessibilityLabel={`Call ${ct.name}`}>
                <Ionicons name="call" size={16} color="#fff" />
                <Text style={fjStyles.primaryTxt}>Call {first(ct.name)}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {/* Trip back */}
        {!stopped && journey.returnAt ? (
          <View style={[fjStyles.card, styles.backCard]} testID="fj-finished-back">
            <View style={styles.tag}><Text style={styles.tagTxt}>BACK BY {journey.returnAt.toUpperCase()}</Text></View>
            <Text style={[styles.cardTitle, { color: '#fff' }]}>Heading back later?</Text>
            <Text style={styles.backSub}>Start the return trip with the same family and the same messages. Just pick the place and when you leave.</Text>
            <Pressable style={(s) => [styles.goldBtn, focusRingStyle(s)]} onPress={planBack} testID="fj-finished-plan-back" accessibilityRole="button" accessibilityLabel="Plan the trip back">
              <Text style={styles.goldTxt}>Plan the trip back</Text>
            </Pressable>
          </View>
        ) : null}

        {stopped ? (
          <Pressable style={(s) => [fjStyles.secondary, focusRingStyle(s)]} onPress={planNew} testID="fj-finished-plan-new" accessibilityRole="button" accessibilityLabel="Plan a new trip">
            <Text style={fjStyles.secondaryTxt}>Plan a new trip</Text>
          </Pressable>
        ) : null}
        <Pressable style={(s) => [troubled ? fjStyles.secondary : fjStyles.primary, focusRingStyle(s)]} onPress={done} testID="fj-finished-done" accessibilityRole="button" accessibilityLabel="Done">
          <Text style={troubled ? fjStyles.secondaryTxt : fjStyles.primaryTxt}>Done</Text>
        </Pressable>
        <Text style={[fjStyles.empty, { textAlign: 'center' }]}>
          This summary stays on your phone until you tap Done. Your location was never shared.
        </Text>
        <JourneyHelpRow />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingVertical: 24 },
  heroGreen: { backgroundColor: '#F1FBF5', borderColor: '#cdeedb' },
  heroGrey: { backgroundColor: '#F3F5F8', borderColor: '#e1e6ec' },
  bigIcon: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  heroTitle: { fontFamily: theme.fonts.displayBold, fontSize: 20, color: c.ink, textAlign: 'center' },
  heroSub: { fontFamily: theme.fonts.body, fontSize: 14, color: c.muted },
  stats: { flexDirection: 'row', alignSelf: 'stretch', justifyContent: 'space-around', marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.border },
  stat: { alignItems: 'center' },
  statNum: { fontFamily: theme.fonts.bodyBold, fontSize: 16, color: c.ink },
  statLbl: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted },
  cardTitle: { fontFamily: theme.fonts.displayBold, fontSize: 15, color: c.ink },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#E6EEF7', alignItems: 'center', justifyContent: 'center' },
  avatarTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: c.navy },
  pName: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.ink },
  badge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  badgeTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 12 },
  troubleCard: { backgroundColor: '#FFF7F6', borderColor: '#f3c9c3' },
  tl: { position: 'relative', paddingLeft: 24 },
  tlLine: { position: 'absolute', left: 6, top: 12, bottom: 12, width: 2, backgroundColor: c.border },
  tlRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, gap: 8 },
  tlDot: { position: 'absolute', left: -24, width: 14, height: 14, borderRadius: 7, borderWidth: 3, borderColor: c.navy, backgroundColor: c.surface },
  tlTxt: { flex: 1, fontFamily: theme.fonts.body, fontSize: 14, color: c.ink },
  tlTime: { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted },
  backCard: { backgroundColor: c.navy, borderColor: c.navy },
  tag: { alignSelf: 'flex-start', backgroundColor: c.goldMuted, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  tagTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 12, color: '#7a5a12' },
  backSub: { fontFamily: theme.fonts.body, fontSize: 13, color: c.onNavyMuted, lineHeight: 18 },
  goldBtn: { backgroundColor: c.gold, borderRadius: 14, minHeight: 50, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  goldTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.navy },
});
