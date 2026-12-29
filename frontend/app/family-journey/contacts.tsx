/**
 * Family Journey — contact picker + the four independent sharing permissions.
 * Route: /family-journey/contacts
 *
 * Picking is read-only. "+ Add a person" (16 Dec 2026) opens the same add
 * form as the Trusted circle screen (type in or pick from the phone book), so
 * the new person joins the one Trusted circle list and is ticked here. Each permission needs its own explicit confirmation and can
 * be turned on or off on its own — they are not stacked levels.
 */
import { onCircle } from '@/src/restore/changed';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, Switch, ActivityIndicator } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { useAuth } from '@/src/auth';
import { JourneyHeader, JourneyHelpRow, PhaseBadge, ConfirmSheet, FamilyJourneyOff, fjStyles } from '@/src/familyJourney/ui';
import { loadPickableContacts, type PickableContact } from '@/src/familyJourney/contacts';
import { isLocalOnly, loadJourney, saveJourney, useFamilyJourneyEnabled, type Journey, type JourneyContact } from '@/src/familyJourney/store';
import { MODE_META, modeNote, buildPreview, type PreviewMode } from '@/src/familyJourney/previewCopy';
// NF-UI-REV-10 (Group I, DHARA UI Revision v2.2.1): visible keyboard-focus
// ring + missing a11y labels. No journey/contact-permission logic changes.
import { focusRingStyle } from '@/src/a11yFocus';
import { PersonLanguageRow } from '@/src/components/MessageLanguage';
import { AddPersonSheet, CIRCLE_MAX } from '@/src/familyJourney/AddPersonSheet';
import { getCircle } from '@/src/women/api';
import { samePhone } from '@/src/women/circleSync';
import { resendInvitation } from '@/src/trustedCircle/api';

const c = theme.colors;
const MODES: PreviewMode[] = ['arrival', 'missedCheckin', 'helpRequest'];

export default function JourneyContacts() {
  const router = useRouter();
  const { token, user } = useAuth();
  const ownerName = user?.name || 'You';

  const [journey, setJourney] = useState<Journey | null>(null);
  const [available, setAvailable] = useState<PickableContact[]>([]);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<{ contactId: string; mode: PreviewMode } | null>(null);
  const { enabled, loaded: switchLoaded } = useFamilyJourneyEnabled();
  const [showAdd, setShowAdd] = useState(false);
  const [addMsg, setAddMsg] = useState('');
  const [circleCount, setCircleCount] = useState(0);

  const refreshCircleCount = useCallback(() => {
    getCircle().then(list => setCircleCount(list.length)).catch(() => {});
  }, []);
  useEffect(() => onCircle(refreshCircleCount), [refreshCircleCount]);
  useFocusEffect(refreshCircleCount);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      loadJourney().then(j => { if (alive) setJourney(j); });
      return () => { alive = false; };
    }, []),
  );

  useEffect(() => {
    let alive = true;
    loadPickableContacts(token).then(list => {
      if (!alive) return;
      setAvailable(list);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [token]);

  // A person was just added to the Trusted circle: reload the list and tick them.
  const onAdded = async (phone: string, message: string) => {
    setShowAdd(false);
    setAddMsg(message);
    refreshCircleCount();
    const list = await loadPickableContacts(token);
    setAvailable(list);
    const fresh = await loadJourney();
    const base = fresh || journey;
    const added = list.find(ct => samePhone(ct.phone, phone));
    if (base && added && !base.contacts.some(x => x.id === added.id)) {
      await persist({
        ...base,
        contacts: [...base.contacts, { id: added.id, name: added.name, phone: added.phone, source: added.source, linkId: added.linkId, arrival: false, missedCheckin: false, helpRequest: false } as JourneyContact],
      });
    }
  };

  const [resent, setResent] = useState<Record<string, string>>({});
  const sendAgain = async (ct: PickableContact) => {
    if (!token || !ct.linkId) return;
    setResent(r => ({ ...r, [ct.id]: 'Sending…' }));
    try {
      await resendInvitation(token, ct.linkId);
      setResent(r => ({ ...r, [ct.id]: 'Sent again' }));
    } catch (e: any) {
      setResent(r => ({ ...r, [ct.id]: e?.message || 'Could not send it again' }));
    }
  };

  const circleFull = circleCount >= CIRCLE_MAX;
  const addButton = (testID: string) => (
    <Pressable
      style={(s) => [styles.addBtn, circleFull && styles.addBtnOff, focusRingStyle(s)]}
      onPress={() => { setAddMsg(''); setShowAdd(true); }}
      disabled={circleFull}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={circleFull ? `Circle full, ${CIRCLE_MAX} of ${CIRCLE_MAX}` : 'Add a person'}
    >
      <Ionicons name={circleFull ? 'people' : 'person-add'} size={18} color={circleFull ? c.onSurfaceSecondary : c.navy} />
      <Text style={[styles.addTxt, circleFull && { color: c.onSurfaceSecondary }]}>
        {circleFull ? `Circle full (${CIRCLE_MAX} of ${CIRCLE_MAX})` : 'Add a person'}
      </Text>
    </Pressable>
  );

  const persist = async (next: Journey) => {
    setJourney(next);
    await saveJourney(next);
  };

  const picked = (id: string) => journey?.contacts.find(ct => ct.id === id);

  const togglePicked = async (ct: PickableContact) => {
    if (!journey) return;
    const exists = picked(ct.id);
    const contacts = exists
      ? journey.contacts.filter(x => x.id !== ct.id)
      : [...journey.contacts, { id: ct.id, name: ct.name, phone: ct.phone, source: ct.source, linkId: ct.linkId, arrival: false, missedCheckin: false, helpRequest: false } as JourneyContact];
    await persist({ ...journey, contacts });
  };

  const setMode = async (contactId: string, mode: PreviewMode, value: boolean) => {
    if (!journey) return;
    const contacts = journey.contacts.map(ct => (ct.id === contactId ? { ...ct, [mode]: value } : ct));
    await persist({ ...journey, contacts });
  };

  const onModeSwitch = (contactId: string, mode: PreviewMode, value: boolean) => {
    if (!value) { setMode(contactId, mode, false); return; }
    setPending({ contactId, mode });           // turning ON always asks first
  };

  const pendingContact = pending ? journey?.contacts.find(ct => ct.id === pending.contactId) : null;
  const pendingPreview = pending && journey ? buildPreview(pending.mode, journey, ownerName) : null;

  if (switchLoaded && !enabled) return <FamilyJourneyOff />;

  if (!journey) {
    return (
      <View style={fjStyles.root} testID="fj-contacts-screen">
        <JourneyHeader title="Choose contacts" />
        <ScrollView contentContainerStyle={fjStyles.body}>
          <Text style={fjStyles.empty}>Plan a journey first, then come back to choose contacts.</Text>
          <Pressable style={(s) => [fjStyles.primary, focusRingStyle(s)]} onPress={() => router.replace('/family-journey/new')} testID="fj-contacts-plan-first" accessibilityRole="button" accessibilityLabel="Plan a journey">
            <Text style={fjStyles.primaryTxt}>Plan a journey</Text>
          </Pressable>
          <JourneyHelpRow />
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={fjStyles.root} testID="fj-contacts-screen">
      <JourneyHeader title="Choose contacts" subtitle={journey.destination || 'Your journey'} />
      <ScrollView contentContainerStyle={fjStyles.body} showsVerticalScrollIndicator={false}>
        <View style={fjStyles.card}>
          <Text style={fjStyles.cardTitle}>From your Trusted Circle</Text>
          <Text style={fjStyles.cardSub}>
            Tick the people for this journey. Someone missing? Add them here: type their details or pick
            them from your phone book. They join your Trusted Circle too.
          </Text>
          <PhaseBadge testID="fj-contacts-preview-badge" />
        </View>

        {addMsg ? (
          <View style={styles.addMsg} testID="fj-add-done"><Text style={styles.addMsgTxt}>{addMsg}</Text></View>
        ) : null}

        {loading ? (
          <ActivityIndicator color={c.navy} style={{ marginTop: 12 }} />
        ) : available.length === 0 ? (
          <View style={fjStyles.card}>
            <Text style={fjStyles.cardTitle}>No trusted contacts saved yet</Text>
            <Text style={fjStyles.cardSub}>
              Add someone now (type them in or pick from your phone book), or keep this journey local-only.
            </Text>
            {addButton('fj-add-person-empty')}
            <Pressable style={(s) => [fjStyles.secondary, focusRingStyle(s)]} onPress={() => router.push('/women/trusted-circle')} testID="fj-open-trusted-circle" accessibilityRole="button" accessibilityLabel="Open Trusted Circle">
              <Text style={fjStyles.secondaryTxt}>Open Trusted Circle</Text>
            </Pressable>
          </View>
        ) : (
          [...available.map(ct => {
            const sel = picked(ct.id);
            return (
              <View key={ct.id} style={fjStyles.card} testID={`fj-contact-${ct.id}`}>
                <Pressable
                  style={(s) => [styles.ctRow, focusRingStyle(s)]}
                  onPress={() => togglePicked(ct)}
                  testID={`fj-pick-${ct.id}`}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: !!sel }}
                  accessibilityLabel={`${ct.name}, ${ct.phone}`}
                >
                  <View style={[styles.checkbox, sel && styles.checkboxOn]}>
                    {sel ? <Ionicons name="checkmark" size={16} color="#fff" /> : null}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={fjStyles.cardTitle}>{ct.name}</Text>
                    <Text style={fjStyles.cardSub}>{ct.phone}</Text>
                  </View>
                  {ct.linkState === 'accepted' ? (
                    <View style={[styles.badge, styles.badgeOk]} testID={`fj-ok-${ct.id}`}><Text style={[styles.badgeTxt, { color: '#1E5E3A' }]}>✓ OK</Text></View>
                  ) : ct.linkState === 'pending' ? (
                    <View style={[styles.badge, styles.badgeWait]} testID={`fj-waiting-${ct.id}`}><Text style={[styles.badgeTxt, { color: '#8a5a00' }]}>Waiting for OK</Text></View>
                  ) : (
                    <View style={[styles.badge, styles.badgeOff]} testID={`fj-local-${ct.id}`}><Text style={[styles.badgeTxt, { color: c.onSurfaceSecondary }]}>On this phone</Text></View>
                  )}
                </Pressable>
                {ct.linkState === 'pending' ? (
                  <Text style={styles.waitNote}>
                    {ct.name.split(' ')[0]} gets nothing until they tap OK.{' '}
                    {resent[ct.id]
                      ? <Text style={styles.waitNoteStrong}>{resent[ct.id]}</Text>
                      : <Text style={styles.link} onPress={() => sendAgain(ct)} testID={`fj-send-again-${ct.id}`} accessibilityRole="button">Send again</Text>}
                  </Text>
                ) : ct.linkState === 'none' ? (
                  <Text style={styles.waitNote}>Saved on this phone only, so DHARA can&rsquo;t message them. Remove and add them again to send the OK message.</Text>
                ) : null}

                {ct.linkId ? (
                  <PersonLanguageRow
                    link={{ id: ct.linkId, contact_language: ct.contactLanguage, chosen_language: ct.chosenLanguage, invitee_user_id: ct.inviteeUserId ?? null }}
                    token={token}
                    style={styles.language}
                  />
                ) : null}

                {sel ? (
                  <View style={styles.modes}>
                    <View style={fjStyles.pill}>
                      <Text style={fjStyles.pillTxt}>
                        {isLocalOnly(sel) ? 'ALL OFF: HEARS NOTHING' : 'DHARA TELLS THEM: APP, WHATSAPP OR EMAIL'}
                      </Text>
                    </View>
                    {MODES.map(mode => (
                      <View key={mode} style={styles.modeRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.modeTitle}>{MODE_META[mode].title}</Text>
                          <Text style={fjStyles.cardSub}>{modeNote(mode)}</Text>
                        </View>
                        <Switch
                          testID={`fj-mode-${mode}-${ct.id}`}
                          accessibilityLabel={`${MODE_META[mode].title} for ${ct.name}`}
                          value={!!sel[mode]}
                          onValueChange={v => onModeSwitch(ct.id, mode, v)}
                          trackColor={{ true: c.navy, false: c.borderStrong }}
                          thumbColor="#fff"
                        />
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            );
          }), <View key="__add">{addButton('fj-add-person')}</View>]
        )}

        <Pressable style={(s) => [fjStyles.primary, focusRingStyle(s)]} onPress={() => router.push('/family-journey/preview')} testID="fj-contacts-continue" accessibilityRole="button" accessibilityLabel="See the preview">
          <Text style={fjStyles.primaryTxt}>See the preview</Text>
        </Pressable>
        <Text style={fjStyles.empty}>
          Only people who tapped OK are told. Your location is never shared from Family Journey.
        </Text>

        <JourneyHelpRow />
      </ScrollView>

      <ConfirmSheet
        visible={!!pending}
        title={pending ? `Turn on ${MODE_META[pending.mode].title.toLowerCase()}?` : ''}
        body={
          pending && pendingContact && pendingPreview
            ? `${pendingContact.name} will get this by app notification, WhatsApp or email:\n\n“${pendingPreview.heading}. ${pendingPreview.body}”\n\n${modeNote(pending.mode)} You can turn this off again at any time.`
            : ''
        }
        confirmLabel="Turn it on"
        onConfirm={async () => {
          if (pending) await setMode(pending.contactId, pending.mode, true);
          setPending(null);
        }}
        onCancel={() => setPending(null)}
        testID="fj-mode-confirm"
      />

      <AddPersonSheet
        visible={showAdd}
        token={token}
        circleCount={circleCount}
        onClose={() => setShowAdd(false)}
        onAdded={onAdded}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  ctRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  checkbox: {
    width: 26, height: 26, borderRadius: 8, borderWidth: 1.5, borderColor: c.borderStrong,
    alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface,
  },
  checkboxOn: { backgroundColor: c.navy, borderColor: c.navy },
  modes: { marginTop: 10, gap: 12, borderTopWidth: 1, borderTopColor: c.divider, paddingTop: 12 },
  modeRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  modeTitle: { fontFamily: theme.fonts.bodySemiBold, fontSize: 13, color: c.ink },
  addBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48,
    borderRadius: 14, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.navy, backgroundColor: c.surface,
    marginTop: 4,
  },
  addBtnOff: { borderColor: c.borderStrong, borderStyle: 'solid' },
  addTxt: { fontFamily: theme.fonts.bodySemiBold, fontSize: 15, color: c.navy },
  badge: { borderRadius: 20, paddingHorizontal: 10, paddingVertical: 4 },
  badgeOk: { backgroundColor: '#E8F5EE' },
  badgeWait: { backgroundColor: '#FFF3D6' },
  badgeOff: { backgroundColor: c.surfaceSecondary },
  badgeTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 12 },
  waitNote: { fontFamily: theme.fonts.body, fontSize: 13, color: c.onSurfaceSecondary, marginTop: 8, marginLeft: 38 },
  language: { marginTop: 8, marginLeft: 38 },
  waitNoteStrong: { fontFamily: theme.fonts.bodySemiBold, color: '#1E5E3A' },
  link: { fontFamily: theme.fonts.bodySemiBold, color: c.navy, textDecorationLine: 'underline' },
  addMsg: { backgroundColor: '#E8F5EE', borderRadius: 12, padding: 12 },
  addMsgTxt: { fontFamily: theme.fonts.body, fontSize: 13, color: '#1E5E3A' },
});
