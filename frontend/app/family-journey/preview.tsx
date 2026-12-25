/**
 * Family Journey — per-contact, per-mode preview (Phase 1).
 * Route: /family-journey/preview
 *
 * Shows what each chosen person will get (16 Dec 2026: the real app
 * notification / WhatsApp / email wording), who hears nothing, and who has
 * not tapped OK yet. "Start journey" starts it on DHARA's server, which sends
 * the alerts. Nothing is sent from this screen itself.
 */
import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { useAuth } from '@/src/auth';
import { JourneyHeader, JourneyHelpRow, AlertsBadge, FamilyJourneyOff, fjStyles } from '@/src/familyJourney/ui';
import { startServerJourney, linkIdOf } from '@/src/familyJourney/server';
import { ctxFromJourney, showOngoing } from '@/src/familyJourney/ongoing';
import { loadPickableContacts, type PickableContact } from '@/src/familyJourney/contacts';
import { isLocalOnly, loadJourney, saveJourney, useFamilyJourneyEnabled, type Journey } from '@/src/familyJourney/store';
import { MODE_META, buildPreview, enabledModes } from '@/src/familyJourney/previewCopy';
// NF-UI-REV-10 (Group I, DHARA UI Revision v2.2.1): visible keyboard-focus
// ring + missing a11y labels. No journey logic changes.
import { focusRingStyle } from '@/src/a11yFocus';
import { TextAsWritten } from '@/src/lang/components';

const c = theme.colors;

export default function JourneyPreview() {
  const router = useRouter();
  const { user, token } = useAuth();
  const ownerName = user?.name || 'You';
  const [journey, setJourney] = useState<Journey | null>(null);
  const [people, setPeople] = useState<PickableContact[]>([]);
  const [starting, setStarting] = useState(false);
  const [startErr, setStartErr] = useState('');
  const { enabled, loaded: switchLoaded } = useFamilyJourneyEnabled();

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      loadJourney().then(j => { if (alive) setJourney(j); });
      loadPickableContacts(token).then(list => { if (alive) setPeople(list); });
      return () => { alive = false; };
    }, [token]),
  );

  /** Server link + OK state for a chosen person (by link, else by phone). */
  const personOf = (id: string) => people.find(p => p.id === id);

  const start = async () => {
    if (!journey || starting) return;
    setStarting(true); setStartErr('');
    const now = Date.now();
    // Each chosen person's server link, so the server knows who to tell.
    const contacts = journey.contacts.map(ct => ({ ...ct, linkId: ct.linkId || personOf(ct.id)?.linkId }));
    let serverToken: string | null = null;
    let serverDeadline: string | null = null;
    const anyone = contacts.some(ct => linkIdOf(ct) && !isLocalOnly(ct));
    if (token && anyone) {
      try {
        const r = await startServerJourney(token, { ...journey, contacts });
        serverToken = r.token; serverDeadline = r.expectedAt;
      } catch (e: any) {
        setStarting(false);
        setStartErr(`${e?.message || 'Could not start the journey'}. Your family would not be told, so please try again.`);
        return;
      }
    }
    await saveJourney({ ...journey, contacts, status: 'active', startedAt: now, lastCheckinAt: now, endedAt: null, serverToken, serverDeadline });
    // Pinned "trip running" notification with Check in / I've arrived / Stop (Android).
    const ctx = ctxFromJourney(user?.id, { ...journey, contacts, serverToken, serverDeadline });
    if (ctx) showOngoing(ctx).catch(() => {});
    setStarting(false);
    // Drop the plan/contacts/preview screens so Back from a running journey
    // never reopens the setup flow.
    try {
      router.dismissTo('/family-journey');
      router.push('/family-journey/active');
    } catch {
      router.replace('/family-journey/active');
    }
  };

  const chosen = journey?.contacts ?? [];
  const anySharing = chosen.some(ct => !isLocalOnly(ct));

  if (switchLoaded && !enabled) return <FamilyJourneyOff />;

  return (
    <View style={fjStyles.root} testID="fj-preview-screen">
      <JourneyHeader title="Preview" subtitle={journey?.destination || 'Your journey'} />
      <ScrollView contentContainerStyle={fjStyles.body} showsVerticalScrollIndicator={false}>
        <View style={fjStyles.card}>
          <Text style={fjStyles.cardTitle}>What each person will get</Text>
          <Text style={fjStyles.cardSub}>
            DHARA sends these as an app notification, or on WhatsApp or email if they don&rsquo;t have the app.
            Nothing is sent from this screen.
          </Text>
          <AlertsBadge testID="fj-preview-top-badge" />
        </View>

        {chosen.length === 0 ? (
          <View style={fjStyles.card}>
            <Text style={fjStyles.cardTitle}>Nobody will be told</Text>
            <Text style={fjStyles.cardSub}>
              You have not chosen anyone for this journey. Your check-ins and arrival stay on this phone.
            </Text>
          </View>
        ) : !anySharing ? (
          <View style={fjStyles.card}>
            <Text style={fjStyles.cardTitle}>Nobody will be told</Text>
            <Text style={fjStyles.cardSub}>
              {chosen.map(ct => ct.name).join(', ')} {chosen.length > 1 ? 'are' : 'is'} on this journey, but every
              message is switched off, so they will hear nothing.
            </Text>
          </View>
        ) : null}

        {chosen.filter(ct => !isLocalOnly(ct)).map(ct => (
          <View key={ct.id} style={styles.group} testID={`fj-preview-contact-${ct.id}`}>
            <Text style={styles.groupTitle}>{ct.name}</Text>
            {personOf(ct.id)?.linkState !== 'accepted' ? (
              <Text style={styles.waiting} testID={`fj-preview-waiting-${ct.id}`}>
                {personOf(ct.id)?.linkState === 'pending'
                  ? `Waiting for ${ct.name.split(' ')[0]} to tap OK. Until then they get nothing.`
                  : `${ct.name.split(' ')[0]} is only saved on this phone, so DHARA can't reach them. Add them again with "Add a person".`}
              </Text>
            ) : null}
            {enabledModes(ct).map(mode => {
              const p = buildPreview(mode, journey!, ownerName);
              return (
                <View key={mode} style={styles.msgCard} testID={`fj-preview-${mode}-${ct.id}`}>
                  <Text style={styles.msgKind}>{MODE_META[mode].title.toUpperCase()}</Text>
                  <View style={styles.msgBubble}>
                    <View style={styles.msgFrom}>
                      <Ionicons name="notifications-outline" size={14} color={c.navy} />
                      <Text style={styles.msgFromTxt}>DHARA</Text>
                    </View>
                    {/* The family gets these words in English, so show them that way. */}
                    <TextAsWritten style={styles.msgHeading}>{p.heading}</TextAsWritten>
                    <TextAsWritten style={styles.msgBody} selectable>{p.body}</TextAsWritten>
                  </View>
                </View>
              );
            })}
          </View>
        ))}

        {chosen.filter(ct => isLocalOnly(ct)).length > 0 && anySharing ? (
          <View style={fjStyles.card} testID="fj-preview-hears-nothing">
            <Text style={fjStyles.cardTitle}>Will hear nothing</Text>
            <Text style={fjStyles.cardSub}>
              {chosen.filter(ct => isLocalOnly(ct)).map(ct => ct.name).join(', ')}: all messages are switched off.
            </Text>
          </View>
        ) : null}

        {startErr ? <Text style={styles.err} testID="fj-preview-start-error">{startErr}</Text> : null}

        <Pressable style={(s) => [fjStyles.secondary, focusRingStyle(s)]} onPress={() => router.push('/family-journey/contacts')} testID="fj-preview-edit" accessibilityRole="button" accessibilityLabel="Change contacts or permissions">
          <Ionicons name="create-outline" size={16} color={c.navy} />
          <Text style={fjStyles.secondaryTxt}>Change contacts or permissions</Text>
        </Pressable>

        {journey?.status === 'active' ? (
          <Pressable
            style={(s) => [fjStyles.primary, focusRingStyle(s)]}
            onPress={() => {
              // Return to the running journey itself, not merely one screen back
              // (the plan/contacts screens may sit in between).
              try { router.dismissTo('/family-journey/active'); }
              catch { router.replace('/family-journey/active'); }
            }}
            testID="fj-preview-back-active"
            accessibilityRole="button"
            accessibilityLabel="Back to journey"
          >
            <Text style={fjStyles.primaryTxt}>Back to journey</Text>
          </Pressable>
        ) : (
          <Pressable style={(s) => [fjStyles.primary, starting && { opacity: 0.7 }, focusRingStyle(s)]} onPress={start} disabled={!journey || starting} testID="fj-preview-start" accessibilityRole="button" accessibilityLabel="Start journey" accessibilityState={{ disabled: !journey || starting }}>
            <Text style={fjStyles.primaryTxt}>{starting ? 'Starting…' : 'Start journey'}</Text>
          </Pressable>
        )}

        <JourneyHelpRow />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 10 },
  groupTitle: { fontFamily: theme.fonts.displayBold, fontSize: 14, color: c.ink, marginTop: 4 },
  msgCard: { backgroundColor: c.surface, borderRadius: theme.radius.md, borderWidth: 1, borderColor: c.border, padding: 14 },
  msgKind: { fontFamily: theme.fonts.bodyBold, fontSize: 12, color: c.muted, letterSpacing: 0.4 },
  msgBubble: { backgroundColor: c.surfaceSecondary, borderRadius: theme.radius.md, padding: 14, marginTop: 10, gap: 4 },
  msgFrom: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 },
  msgFromTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 12, color: c.navy, letterSpacing: 0.3 },
  msgHeading: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: c.ink },
  msgBody: { fontFamily: theme.fonts.body, fontSize: 13, color: c.ink, lineHeight: 18 },
  waiting: { fontFamily: theme.fonts.body, fontSize: 13, color: '#8a5a00', backgroundColor: '#FFF3D6', borderRadius: 10, padding: 10 },
  err: { fontFamily: theme.fonts.body, fontSize: 13, color: '#B42318', textAlign: 'center' },
});
