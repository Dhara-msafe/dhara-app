/**
 * Family Journey — home.
 * Route: /family-journey
 *
 * 16 Dec 2026 (Callistus): one clear "Plan a trip" button, a "How it works"
 * timeline, "My family" with OK / Waiting badges, and ALL the earlier wording
 * kept, moved to a "Good to know" section at the bottom.
 */
import { onCircle } from '@/src/restore/changed';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, Switch } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { JourneyHeader, JourneyHelpRow, ConfirmSheet, fjStyles } from '@/src/familyJourney/ui';
import { loadJourney, clearJourney, useFamilyJourneyEnabled, type Journey } from '@/src/familyJourney/store';
import { loadPickableContacts, type PickableContact } from '@/src/familyJourney/contacts';
import { AddPersonSheet, CIRCLE_MAX } from '@/src/familyJourney/AddPersonSheet';
import { getCircle } from '@/src/women/api';
import { useAuth } from '@/src/auth';
import { focusRingStyle } from '@/src/a11yFocus';
import { VOICE_SAFETY_ENABLED } from '@/src/safety/handsFreeState';

const c = theme.colors;

const STEPS: { icon: keyof typeof Ionicons.glyphMap; tint: string; bg: string; title: string; body: string }[] = [
  { icon: 'location', tint: '#B42318', bg: '#FDECEA', title: 'Pick the place and times', body: 'Search, use the map or a saved place. Add when you leave and when you expect to arrive.' },
  { icon: 'people', tint: c.navy, bg: '#E6EEF7', title: 'Pick your family', body: 'Choose who hears what: arrival, a missed check-in or a call for help.' },
  { icon: 'notifications', tint: '#8A6A1E', bg: c.goldMuted, title: 'They hear at the right moment', body: 'When you arrive, if you miss a check-in, or when you ask for help.' },
];

const CHANNELS: { icon: keyof typeof Ionicons.glyphMap; label: string }[] = [
  { icon: 'phone-portrait-outline', label: 'App' },
  { icon: 'logo-whatsapp', label: 'WhatsApp' },
  { icon: 'mail-outline', label: 'Email' },
];

// The earlier home-screen wording, kept word for word (Callistus, 16 Dec).
const DETAILS: { icon: keyof typeof Ionicons.glyphMap; text: string }[] = [
  { icon: 'chatbubbles-outline', text: 'DHARA tells the people you choose by app notification, WhatsApp or email: when you arrive, if you miss a check-in, or when you ask for help. Each person first taps OK once. No SMS and no location is shared.' },
  { icon: 'map-outline', text: 'Choose the place (search, map or saved place) and the timings you expect. Then choose which trusted contacts could be told, and exactly what they would see.' },
  { icon: 'close-circle-outline', text: 'No SMS: DHARA sends by app notification, WhatsApp or email.' },
  { icon: 'checkmark-circle-outline', text: 'Only people who tapped OK are told, and only what you chose for each.' },
  { icon: 'eye-off-outline', text: 'No location is collected, stored or shared, not even a last-known point.' },
  { icon: 'business-outline', text: 'No school, employer, hostel or any institution receives anything.' },
];

export default function FamilyJourneyHub() {
  const router = useRouter();
  const { token } = useAuth();
  const { enabled, loaded, setEnabled } = useFamilyJourneyEnabled();
  const [journey, setJourney] = useState<Journey | null>(null);
  const [askDiscard, setAskDiscard] = useState(false);
  const [family, setFamily] = useState<PickableContact[] | null>(null);
  const [circleCount, setCircleCount] = useState(0);
  const [showAdd, setShowAdd] = useState(false);
  const [addMsg, setAddMsg] = useState('');

  const reloadFamily = useCallback(() => {
    loadPickableContacts(token).then(setFamily).catch(() => setFamily([]));
    getCircle().then(list => setCircleCount(list.length)).catch(() => {});
  }, [token]);

  useEffect(() => onCircle(reloadFamily), [reloadFamily]);
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      loadJourney().then(j => { if (alive) setJourney(j); });
      reloadFamily();
      return () => { alive = false; };
    }, [reloadFamily]),
  );

  const finished = journey && (journey.status === 'ended' || (journey.status === 'active' && !!journey.arrivedAt));
  const active = journey && journey.status === 'active' && !finished;
  const draft = journey && journey.status === 'draft';
  const circleFull = circleCount >= CIRCLE_MAX;

  return (
    <View style={fjStyles.root} testID="family-journey-hub">
      <JourneyHeader title="Family Journey" />
      <ScrollView contentContainerStyle={fjStyles.body} showsVerticalScrollIndicator={false}>
        <View style={[fjStyles.card, styles.toggleCard]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.toggleTitle}>{enabled ? 'Family Journey is on' : 'Family Journey is off'}</Text>
            <Text style={fjStyles.cardSub}>
              {enabled ? 'Your family hears about your trips.' : 'Hidden everywhere in DHARA. Nothing is sent to anyone.'}
            </Text>
          </View>
          <Switch
            testID="fj-master-toggle"
            accessibilityLabel="Family Journey"
            value={enabled}
            onValueChange={setEnabled}
            trackColor={{ true: c.navy, false: c.borderStrong }}
            thumbColor="#fff"
          />
        </View>

        {!loaded ? null : !enabled ? (
          <Text style={fjStyles.empty}>
            Turn Family Journey back on above whenever you want it. Emergency help and legal help below stay
            available either way.
          </Text>
        ) : (
          <>
            {finished ? (
              <Pressable style={(s) => [styles.hero, focusRingStyle(s)]} onPress={() => router.navigate('/family-journey/finished')} testID="fj-open-finished" accessibilityRole="button" accessibilityLabel="See your trip summary">
                <View style={[styles.heroIcon, { backgroundColor: 'rgba(52,199,123,0.22)' }]}><Ionicons name={journey!.endReason === 'stopped' ? 'stop' : 'checkmark'} size={24} color="#7FE0A8" /></View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.heroEyebrow}>{journey!.endReason === 'stopped' ? 'TRIP STOPPED' : 'TRIP FINISHED'}</Text>
                  <Text style={styles.heroTitle} numberOfLines={1}>{journey!.destination || 'Your trip'}</Text>
                  <Text style={styles.heroSub}>See your trip summary</Text>
                </View>
                <Ionicons name="chevron-forward" size={22} color="#fff" />
              </Pressable>
            ) : active ? (
              <Pressable style={(s) => [styles.hero, focusRingStyle(s)]} onPress={() => router.navigate('/family-journey/active')} testID="fj-resume-active" accessibilityRole="button" accessibilityLabel={`Open journey: ${journey!.destination || 'Your journey'}, in progress`}>
                <View style={[styles.heroIcon, { backgroundColor: 'rgba(52,199,123,0.22)' }]}><View style={styles.liveDot} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.heroEyebrow}>TRIP IN PROGRESS</Text>
                  <Text style={styles.heroTitle} numberOfLines={1}>{journey!.destination || 'Your journey'}</Text>
                  <Text style={styles.heroSub}>Check in, mark arrived or stop</Text>
                </View>
                <Ionicons name="chevron-forward" size={22} color="#fff" />
              </Pressable>
            ) : draft ? (
              <View style={fjStyles.card}>
                <View style={fjStyles.pill}><Text style={fjStyles.pillTxt}>DRAFT SAVED ON THIS PHONE</Text></View>
                <Text style={fjStyles.cardTitle}>{journey!.destination || 'Untitled journey'}</Text>
                <Text style={fjStyles.cardSub}>You have a trip you have not started yet.</Text>
                <Pressable style={(s) => [fjStyles.primary, { marginTop: 8 }, focusRingStyle(s)]} onPress={() => router.push('/family-journey/contacts')} testID="fj-continue-draft" accessibilityRole="button" accessibilityLabel="Continue setup">
                  <Text style={fjStyles.primaryTxt}>Continue setup</Text>
                </Pressable>
                <Pressable style={(s) => [fjStyles.secondary, focusRingStyle(s)]} onPress={() => setAskDiscard(true)} testID="fj-discard-draft" accessibilityRole="button" accessibilityLabel="Discard draft">
                  <Text style={fjStyles.secondaryTxt}>Discard draft</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable style={(s) => [styles.hero, focusRingStyle(s)]} onPress={() => router.push('/family-journey/new')} testID="fj-start-plan" accessibilityRole="button" accessibilityLabel="Plan a trip">
                <View style={styles.heroIcon}><Ionicons name="navigate" size={24} color={c.gold} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.heroTitle}>Plan a trip</Text>
                  <Text style={styles.heroSub}>Place, times and who to tell</Text>
                </View>
                <Ionicons name="chevron-forward" size={22} color="#fff" />
              </Pressable>
            )}

            {/* How it works: a three-step timeline */}
            <View style={fjStyles.card} testID="fj-how-it-works">
              <Text style={styles.sectionTitle}>How it works</Text>
              <View style={{ marginTop: 6 }}>
                {STEPS.map((st, i) => (
                  <View key={st.title} style={styles.stepRow}>
                    <View style={styles.stepRail}>
                      <View style={[styles.stepIcon, { backgroundColor: st.bg }]}>
                        <Ionicons name={st.icon} size={20} color={st.tint} />
                      </View>
                      {i < STEPS.length - 1 ? <View style={styles.stepLine} /> : null}
                    </View>
                    <View style={[styles.stepText, i === STEPS.length - 1 && { paddingBottom: 0 }]}>
                      <Text style={styles.stepNum}>STEP {i + 1}</Text>
                      <Text style={styles.stepTitle}>{st.title}</Text>
                      <Text style={fjStyles.cardSub}>{st.body}</Text>
                    </View>
                  </View>
                ))}
              </View>
              <View style={styles.channelRow}>
                {CHANNELS.map(ch => (
                  <View key={ch.label} style={styles.channel}>
                    <Ionicons name={ch.icon} size={14} color={c.navy} />
                    <Text style={styles.channelTxt}>{ch.label}</Text>
                  </View>
                ))}
              </View>
            </View>

            {/* My family */}
            <View style={fjStyles.card} testID="fj-my-family">
              <Text style={styles.sectionTitle}>My family</Text>
              {family && family.length === 0 ? (
                <Text style={fjStyles.cardSub}>No one yet. Add the people who should hear about your trips.</Text>
              ) : null}
              {(family || []).map(p => (
                <View key={p.id} style={styles.personRow} testID={`fj-home-person-${p.id}`}>
                  <View style={styles.avatar}><Text style={styles.avatarTxt}>{(p.name || '?').trim().charAt(0).toUpperCase()}</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.personName}>{p.name}</Text>
                    <Text style={fjStyles.cardSub}>{p.phone}</Text>
                  </View>
                  {p.linkState === 'accepted' ? (
                    <View style={[styles.badge, { backgroundColor: c.successSoft }]}><Text style={[styles.badgeTxt, { color: '#1E5E3A' }]}>✓ OK</Text></View>
                  ) : p.linkState === 'pending' ? (
                    <View style={[styles.badge, { backgroundColor: c.goldMuted }]}><Text style={[styles.badgeTxt, { color: '#8a5a00' }]}>Waiting for OK</Text></View>
                  ) : (
                    <View style={[styles.badge, { backgroundColor: c.surfaceSecondary }]}><Text style={[styles.badgeTxt, { color: c.onSurfaceSecondary }]}>On this phone</Text></View>
                  )}
                </View>
              ))}
              {addMsg ? <Text style={styles.addMsg} testID="fj-home-add-done">{addMsg}</Text> : null}
              <Pressable
                style={(s) => [styles.addBtn, circleFull && { opacity: 0.55 }, focusRingStyle(s)]}
                onPress={() => { if (!circleFull) setShowAdd(true); }}
                disabled={circleFull}
                testID="fj-home-add-person"
                accessibilityRole="button"
                accessibilityLabel={circleFull ? `Family full, ${CIRCLE_MAX} of ${CIRCLE_MAX}` : 'Add a person'}
              >
                <Ionicons name={circleFull ? 'people' : 'add'} size={18} color={c.navy} />
                <Text style={fjStyles.secondaryTxt}>{circleFull ? `Full (${CIRCLE_MAX} of ${CIRCLE_MAX})` : 'Add a person'}</Text>
              </Pressable>
            </View>

            {/* Voice safety (18 Dec 2026): the same Safety phrases screen as
                Women's Shield and the Me tab — one setting, three ways in. */}
            {VOICE_SAFETY_ENABLED && (
              <Pressable
                style={(s) => [fjStyles.card, { flexDirection: 'row', alignItems: 'center', gap: 12 }, focusRingStyle(s)]}
                onPress={() => router.push('/women/code-phrase?from=family')}
                testID="fj-safety-phrase"
                accessibilityRole="button"
                accessibilityLabel="Safety phrase and voice alert"
              >
                <Ionicons name="mic-outline" size={22} color={c.navy} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.sectionTitle}>Safety phrase & voice alert</Text>
                  <Text style={fjStyles.cardSub}>Say your secret phrase while DHARA is open and your family is alerted.</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={c.muted} />
              </Pressable>
            )}

            {/* Good to know: every line of the earlier wording, kept */}
            <View style={fjStyles.card} testID="fj-good-to-know">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="information-circle" size={20} color={c.navy} />
                <Text style={styles.sectionTitle}>Good to know</Text>
              </View>
              {DETAILS.map(d => (
                <View key={d.text} style={styles.detailRow}>
                  <View style={styles.detailIcon}><Ionicons name={d.icon} size={16} color={c.navy} /></View>
                  <Text style={[fjStyles.cardSub, { flex: 1, fontSize: 13, lineHeight: 19 }]}>{d.text}</Text>
                </View>
              ))}
            </View>
          </>
        )}

        <JourneyHelpRow />
      </ScrollView>

      <AddPersonSheet
        visible={showAdd}
        token={token}
        circleCount={circleCount}
        onClose={() => setShowAdd(false)}
        onAdded={(_phone, message) => { setShowAdd(false); setAddMsg(message); reloadFamily(); }}
      />

      <ConfirmSheet
        visible={askDiscard}
        title="Discard this draft?"
        body="The journey you saved on this phone will be removed. No contact is messaged either way."
        confirmLabel="Discard draft"
        badge="none"
        onConfirm={async () => { await clearJourney(); setJourney(null); setAskDiscard(false); }}
        onCancel={() => setAskDiscard(false)}
        testID="fj-discard-confirm"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  toggleCard: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  toggleTitle: { fontFamily: theme.fonts.displayBold, fontSize: 16, color: c.ink },
  sectionTitle: { fontFamily: theme.fonts.displayBold, fontSize: 16, color: c.ink },

  hero: {
    flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: c.navy, borderRadius: 20,
    paddingVertical: 18, paddingHorizontal: 16,
    shadowColor: c.navy, shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 4,
  },
  heroIcon: { width: 48, height: 48, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  heroEyebrow: { color: '#7FE0A8', fontFamily: theme.fonts.bodyBold, fontSize: 12, letterSpacing: 0.6 },
  heroTitle: { color: '#fff', fontFamily: theme.fonts.displayBold, fontSize: 19 },
  heroSub: { color: c.onNavyMuted, fontFamily: theme.fonts.body, fontSize: 13, marginTop: 2 },
  liveDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: '#34C77B' },

  stepRow: { flexDirection: 'row', gap: 12 },
  stepRail: { alignItems: 'center', width: 40 },
  stepIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  stepLine: { flex: 1, width: 2, backgroundColor: c.border, marginVertical: 4, borderRadius: 1 },
  stepText: { flex: 1, paddingBottom: 18, gap: 2 },
  stepNum: { fontFamily: theme.fonts.bodyBold, fontSize: 12, color: c.goldText, letterSpacing: 0.6 },
  stepTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.ink },
  channelRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.border },
  channel: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.surfaceSecondary, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  channelTxt: { fontFamily: theme.fonts.bodySemiBold, fontSize: 12, color: c.navy },

  personRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderTopWidth: 1, borderTopColor: c.border },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#E6EEF7', alignItems: 'center', justifyContent: 'center' },
  avatarTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: c.navy },
  personName: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.ink },
  badge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  badgeTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 12 },
  addBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 48, marginTop: 4,
    borderRadius: 14, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.borderStrong,
  },
  addMsg: { fontFamily: theme.fonts.body, fontSize: 12, color: '#1E5E3A' },

  detailRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', paddingTop: 4 },
  detailIcon: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#E6EEF7', alignItems: 'center', justifyContent: 'center' },
});
