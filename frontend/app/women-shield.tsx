import { refreshCircle } from '@/src/trustedCircle/circleStore';
import { onCircle, onRestored } from '@/src/restore/changed';
import React from 'react';
import { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, Switch } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { StatusBarCap, SosPill112, Panel, Body, Button } from '@/src/ui/kit';
import { theme } from '@/src/theme';
import { useAuth } from '@/src/auth';
import { listInvitations } from '@/src/trustedCircle/api';
import { tr } from '@/src/ui18n';
import { translate } from '@/src/lang/translate';
import { Divider } from '@/src/components/dhara/SosPill';
import { fetchFlags, fetchHelplines, setCheckin as persistCheckin, getCheckin, getCircle, type Helpline } from '@/src/women/api';
import { loadVisibleRecordings, releaseRecordings } from '@/src/women/evidenceStore'; // Fix (S1-2): count only visible (non-segment) items
import { noteQuickExit } from '@/src/voice/speechGate';
import { activateCover } from '@/src/women/coverState';
import { setShieldHiddenOnHome } from '@/src/women/discreetHome';
import { lockShield, requestManagePin } from '@/src/women/shieldPin';

// openPhone is reserved for when tap-to-call is activated on helpline rows
// NF-UI-REV-09 (Group H, DHARA UI Revision v2.2.1): visible keyboard-focus
// ring only — no contrast/touch-target gaps found on this screen. No logic
// changes.
import { focusRingStyle } from '@/src/a11yFocus';
import { useFamilyJourneyEnabled } from '@/src/familyJourney/store';
import { UI_V22_P6, UI_V22_P8, UI_V22_S4 } from '@/src/uiV22Flags';
import { dialLabel, dialHint, DIAL_LIST_NOTE } from '@/src/emergencyCopy';
import { openPhone } from '@/src/women/helpActions';
// Step S4 (Shield tools, v2.2 design, 23 Nov handover): visual-only reskin
// of the body sections below the (already-dark) header to the dark "Shield
// mode" palette (screen-manifest id 33: "Glow effects simplified; text
// contrast raised"). Coexists with UI_V22_P6/P8, which only affect content
// order and the dialler CTAs, never color. Presentation-only, reversible.
import { shieldColors, shieldGradient } from '@/src/shieldTheme';
import { useGuideScroll, ScreenGuide, type GuideStep } from '@/src/guide/ScreenGuide';
import { guideRef } from '@/src/guide/guideRegistry';
import { guideExtra } from '@/src/guide/guideExtra';
const PRIVACY_COVER_ENABLED = process.env.EXPO_PUBLIC_PRIVACY_COVER_V1 === 'true';

const HEAD_OUT_ENABLED = process.env.EXPO_PUBLIC_SAFETY_SESSION_V1 === 'true';
const CAMPUS_ENABLED   = process.env.EXPO_PUBLIC_CAMPUS_LAYER === 'true';

const c = theme.colors;
const PANIC_LESSON_SEEN_KEY = 'ws_panic_lesson_seen';

const RIGHTS: { key: string; icon: any }[] = [
  { key: 'ws.r.police', icon: 'ribbon-outline' },
  { key: 'ws.r.violence', icon: 'home-outline' },
  { key: 'ws.r.thrown', icon: 'exit-outline' },
  { key: 'ws.r.dowry', icon: 'card-outline' },
  { key: 'ws.r.work', icon: 'briefcase-outline' },
  { key: 'ws.r.stalking', icon: 'eye-off-outline' },
  { key: 'ws.r.photos', icon: 'image-outline' },
  { key: 'ws.r.assault', icon: 'heart-outline' },
  { key: 'ws.r.arrested', icon: 'shield-outline' },
  { key: 'ws.r.children', icon: 'people-outline' },
];

const HELPLINES = ['112', '181', '14490', '1930', '15100', '14416'];

// Full names: the old one-word labels ("NCW", "Talk") did not say who answers.
const HELPLINE_NAMES: Record<string, string> = {
  '112': 'Police / Emergency',
  '181': 'Women Helpline',
  '14490': 'National Commission for Women',
  '1930': 'Cyber Crime Helpline',
  '15100': 'NALSA Legal Aid',
  '14416': 'Tele-MANAS Mental Health',
  '1098': 'Childline',
};
const HELPLINE_ICONS: Record<string, any> = {
  '181': 'woman-outline',
  '14490': 'ribbon-outline',
  '1930': 'laptop-outline',
  '15100': 'briefcase-outline',
  '14416': 'heart-outline',
  '1098': 'happy-outline',
};

// Screen guide, first open after install (owner, 20 Dec 2026). It waits
// while the Shield PIN is on screen.
const SHIELD_GUIDE: GuideStep[] = [
  { target: 'ws.quickexit', key: 's1' },
  { target: 'ws.discreet', key: 's2' },
  { target: 'ws.circle', key: 's3' },
  { target: 'ws.locker', key: 's4' },
  { target: 'ws.headout', key: 's5' },
  { target: 'ws.emergency', key: 's6' },
];

export default function WomenShield() {
  const insets = useSafeAreaInsets();
  const gs = useGuideScroll();
  const router = useRouter();
  const { enabled: familyJourneyOn } = useFamilyJourneyEnabled();
  const { language, user, token: authToken } = useAuth();
  const lang = language.code;
  const [checkin, setCheckin] = useState(true);
  const [helplines, setHelplines] = useState<Helpline[]>([]);
  // v2.2 phase 6: status from openPhone() (same line as on Emergency).
  const [dialStatus, setDialStatus] = useState('');
  const [campusDialStatus, setCampusDialStatus] = useState('');
  const [circleCount, setCircleCount] = useState(0);
  const [lockerCount, setLockerCount] = useState(0);
  const [lockerEnabled, setLockerEnabled] = useState(true); // EL-055: default true; set from flags on mount

  useEffect(() => {
    (async () => {
      const [f, h, ci] = await Promise.all([fetchFlags(), fetchHelplines(), getCheckin()]);
      // EL-055: hide the Evidence Locker tool-row when the flag is off
      if (f && typeof (f as any).evidence_locker_enabled === 'boolean') {
        setLockerEnabled(!!(f as any).evidence_locker_enabled);
      }
      if (h.length) setHelplines(h);
      setCheckin(ci);
    })();
  }, []);

  // A6 (changed by Batch A, owner 20 Dec 2026): the 20-second panic lesson
  // is no longer pushed on top of the first visit (PIN, then the guide, was
  // three layers at once). Its row below shows a gold "New" mark until the
  // lesson has been opened once (the lesson page saves PANIC_LESSON_SEEN_KEY).
  const [lessonNew, setLessonNew] = useState(false);
  useFocusEffect(useCallback(() => {
    AsyncStorage.getItem(PANIC_LESSON_SEEN_KEY).then((v) => setLessonNew(!v)).catch(() => {});
  }, []));

  // Truth-bind the summary counts to real saved state every time this screen
  // gains focus (not just on first mount) — so adding a contact or evidence
  // item and coming back here shows the updated number, not a stale one.
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      const scope = user?.id || 'device';
      // Voice: the no-speech scope for this screen is set by the root layout
      // from the route (hub + /women/*), so it also covers the sub-screens.
      (async () => {
        const [circle, items] = await Promise.all([getCircle(), loadVisibleRecordings(scope)]);
        if (!alive) { releaseRecordings(items); return; }
        setCircleCount(circle.length);
        // 17 Dec 2026: the server list is the Trusted circle (same as the
        // circle screen), so a new phone shows the right number too.
        if (authToken && !user?.is_guest) {
          refreshCircle(authToken)
            .then(links => { if (alive) setCircleCount(links.filter(l => l.status === 'accepted' || l.status === 'pending').length); })
            .catch(() => {});
        }
        setLockerCount(items.length);
        releaseRecordings(items);
      })();
      return () => { alive = false; };
    }, [authToken, user?.id])
  );

  // Brought back after sign-in while this page is open.
  useEffect(() => onCircle(() => { getCircle().then(list => setCircleCount(list.length)).catch(() => {}); }), []);
  useEffect(() => onRestored(() => { getCheckin().then(setCheckin).catch(() => {}); }), []);

  const onCheckin = async (v: boolean) => { setCheckin(v); await persistCheckin(v); };

  // Discreet mode (16 Dec 2026): the old switch blanked the page and was
  // remembered per account, so the hub kept opening blank; clear that old
  // saved value once. (17 Dec 2026: Discreet mode itself is now ended only by
  // the right PIN, in ShieldPinGate, not by opening this page.)
  useEffect(() => {
    if (user?.id) AsyncStorage.removeItem(`ws_discreet_${user.id}`).catch(() => {});
    // Guests have no PIN, so for them opening this page ends Discreet mode.
    if (!user?.id || user?.is_guest) setShieldHiddenOnHome(false);
  }, [user?.id, user?.is_guest]);

  // Hide: leave at once for Home, with the Women's Shield block taken off
  // Home until the right PIN is entered (17 Dec). Like Quick exit, Back does not return
  // here and nothing speaks. Recordings, journeys, Head Out timers and SOS
  // sessions are not touched.
  const hideAndGoHome = () => {
    setShieldHiddenOnHome(true);
    lockShield();
    noteQuickExit();
    router.replace('/(tabs)/home');
  };

  // 29 Dec 2026: the tiles used to open Action plan, which is Coming soon on
  // every build. They now open Ask with the question filled in; the person sends it.
  const askRight = (key: string) => {
    const draft = `${tr(key, lang)}: ${translate('What are my rights?', lang)}`;
    router.push({ pathname: '/(tabs)', params: { draft, entry: Date.now().toString() } } as any);
  };

  // Prefer the verified service directory; fall back to the static labels.
  const nameOf = (num: string) => (HELPLINE_NAMES[num] ? translate(HELPLINE_NAMES[num], lang) : '');
  const shownHelplines = helplines.length
    ? helplines.map(h => ({ num: h.number, label: nameOf(h.number) || h.name, verified: h.verified }))
    : HELPLINES.map(num => ({ num, label: nameOf(num), verified: false }));

  // Privacy cover — visible "Hide" action (amendment: manual trigger)
  const activatePrivacyCover = useCallback(async () => {
    const scope = user?.id || 'device';
    if (user?.id) await AsyncStorage.setItem(`ws_discreet_${user.id}`, '1').catch(() => {});
    await activateCover(scope);
  }, [user?.id]);

  // DHARA-P0-3 (B025): leave this screen instantly for the neutral Home tab.
  // 12 Nov 2026: Home only, same as the Emergency screen's Quick exit. The old
  // jump to google.com showed a blank "refused to connect" page whenever the
  // app runs inside a frame (Emergent preview, embeds).
  const quickExit = () => {
    noteQuickExit();   // voice: nothing speaks after a Quick exit until the next tap
    router.replace('/(tabs)/home');
  };

  const body = (
    <>
      <StatusBarCap color={c.navy} />
      <ScrollView ref={gs.ref} onScroll={gs.onScroll} scrollEventThrottle={64} contentContainerStyle={{ paddingBottom: 32 + insets.bottom }} showsVerticalScrollIndicator={false}>
        {/* Header */}
        <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
          <View style={styles.topRow}>
            <Pressable onPress={() => router.back()} style={(s) => [styles.backBtn, focusRingStyle(s)]} testID="ws-back" accessibilityRole="button" accessibilityLabel="Go back">
              <Ionicons name="chevron-back" size={24} color="#fff" />
            </Pressable>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {/* Privacy Cover — visible manual Hide action (PRIVACY_COVER_V1 gate) */}
              {PRIVACY_COVER_ENABLED && (
                <Pressable onPress={activatePrivacyCover} style={(s) => [styles.hideBtn, focusRingStyle(s)]} testID="ws-hide-btn" accessibilityRole="button" accessibilityLabel="Hide sensitive content">
                  <Ionicons name="eye-off-outline" size={15} color="#fff" />
                  <Text style={styles.hideBtnTxt}>Hide</Text>
                </Pressable>
              )}
              {/* DHARA-P0-3 (B025): one-tap safe exit to a neutral page */}
              <Pressable ref={guideRef('ws.quickexit')} onPress={quickExit} style={(s) => [styles.quickExit, focusRingStyle(s)]} testID="ws-quick-exit" accessibilityRole="button" accessibilityLabel={tr('ws.quickexit', lang)}>
                <Ionicons name="exit-outline" size={16} color={c.navy} />
                <Text style={styles.quickExitTxt}>{tr('ws.quickexit', lang)}</Text>
              </Pressable>
              <SosPill112 testID="ws-sos" />
            </View>
          </View>
          <View style={styles.titleRow}>
            <View style={styles.shieldBox}><Ionicons name="shield-half" size={28} color={c.navy} /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{tr('ws.title', lang)}</Text>
              <Text style={styles.subtitle}>{tr('ws.subtitle', lang)}</Text>
            </View>
          </View>
          <View ref={guideRef('ws.discreet')} collapsable={false} style={styles.discreet} testID="ws-discreet-row">
            <Ionicons name="eye-off-outline" size={22} color="#fff" />
            <View style={{ flex: 1 }}>
              <Text style={styles.discreetTitle}>{tr('ws.discreet.off', lang)}</Text>
              <Text style={styles.discreetSub}>{tr('ws.discreet.sub', lang)}</Text>
            </View>
            <Pressable
              onPress={hideAndGoHome}
              style={(s) => [styles.discreetHideBtn, focusRingStyle(s)]}
              testID="ws-discreet-hide"
              accessibilityRole="button"
              accessibilityLabel={tr('ws.discreet.hideA11y', lang)}
            >
              <Text style={styles.discreetHideTxt}>{tr('ws.discreet.hide', lang)}</Text>
            </Pressable>
          </View>
          {!!user?.id && !user?.is_guest && (
            <View style={styles.pinLine} testID="ws-pin-line">
              <Ionicons name="lock-closed" size={13} color="rgba(255,255,255,0.75)" />
              <Text style={styles.pinLineTxt}>PIN lock on</Text>
              <Text style={styles.pinLineDot}>·</Text>
              <Pressable
                onPress={requestManagePin}
                hitSlop={10}
                style={(s) => [focusRingStyle(s)]}
                testID="ws-change-pin"
                accessibilityRole="button"
                accessibilityLabel="Change your Women's Shield PIN"
              >
                <Text style={styles.pinLineLink}>Change PIN ›</Text>
              </Pressable>
            </View>
          )}
        </View>

        <>

        {/* v2.2 phase 8: safety tools first, rights below (flag ON). */}
        {UI_V22_P8 && <>
        {/* Safety tools */}
        <View style={styles.section}>
          <Text style={styles.h2}>{tr('ws.tools', lang)}</Text>
          <ToolGrid>
            <ToolRow icon="people-outline" guideId="ws.circle" title={tr('ws.circle', lang)} sub={circleCount > 0 ? tr('ws.circle.sub.count', lang).replace('{n}', String(circleCount)) : tr('ws.circle.sub.empty', lang)} action={tr('ws.manage', lang)} onPress={() => router.push('/women/trusted-circle')} />
            <Divider />
            {/* v2.2 phase 8: this switch only stored ws_checkin_enabled on the
                device and nothing ever read it — removed with the flag on.
                "Head out safely" below is the real journey check-in. */}
            {!UI_V22_P8 && <>
            <View style={styles.toolRow}>
              <View style={styles.toolIcon}><Ionicons name="navigate-outline" size={20} color={UI_V22_S4 ? shieldColors.text : c.navy} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.toolTitle}>{tr('ws.checkin', lang)}</Text>
              </View>
              <Switch testID="ws-checkin-switch" accessibilityLabel={tr('ws.checkin', lang)} value={checkin} onValueChange={onCheckin} trackColor={{ true: (UI_V22_S4 ? shieldColors.lavenderBgDeep : c.navy), false: (UI_V22_S4 ? shieldColors.chipBg : c.surfaceTertiary) }} thumbColor="#fff" />
            </View>
            <Divider />
            </>}
            {lockerEnabled && (
              <ToolRow icon="lock-closed-outline" guideId="ws.locker" title={tr('ws.locker', lang)} sub={tr('ws.locker.sub.count', lang).replace('{n}', String(lockerCount))} action={tr('ws.open', lang)} onPress={() => router.push('/women/evidence-locker')} />
            )}
            <Divider />
            <ToolRow icon="mic-outline" title={tr('ws.code', lang)} sub={tr('ws.code.sub', lang)} action={tr('ws.setup', lang)} onPress={() => router.push('/women/code-phrase')} />
            {HEAD_OUT_ENABLED && <>
              <Divider />
              <ToolRow icon="navigate-outline" guideId="ws.headout" title="Head out safely" sub="Set a check-in timer before you leave" action="Set timer" onPress={() => router.push('/women/head-out')} />
            </>}
            {familyJourneyOn && <>
              <Divider />
              <ToolRow icon="people-circle-outline" title="Family Journey" sub="Plan a trip; your family hears what you choose" action="Plan" onPress={() => router.push('/family-journey')} />
            </>}
          </ToolGrid>
          <Pressable style={(s) => [styles.lessonRow, focusRingStyle(s)]} onPress={() => router.push('/women/panic-lesson')} accessibilityRole="button" accessibilityLabel="Learn the 20-second panic trigger for 112">
            <Ionicons name="school-outline" size={18} color={UI_V22_S4 ? shieldColors.gold : c.darkGold} />
            <Text style={styles.lessonTxt}>Learn the 20-second panic trigger for 112</Text>
            {lessonNew && <View style={styles.newBadge} testID="ws-lesson-new"><Text style={styles.newBadgeTxt}>{guideExtra(lang).newBadge}</Text></View>}
            <Ionicons name="chevron-forward" size={18} color={UI_V22_S4 ? shieldColors.textFaint : c.onSurfaceTertiary} />
          </Pressable>
          {/* Redesign v3, stage 6: emergency is one tap from the hub. */}
          <View ref={guideRef('ws.emergency')} collapsable={false}>
          <Panel tone="danger" title="Emergency help" testID="ws-emergency-panel">
            <Body>In immediate danger? Call 112, or see every emergency option.</Body>
            <View style={{ height: 10 }} />
            <Button label="View 112 emergency options" variant="red" full icon="warning-outline" testID="ws-emergency-cta" onPress={() => router.push('/emergency')} />
          </Panel>
          </View>
        </View>

        </>}
        {/* Know your rights */}
        <View style={styles.section}>
          <Text style={styles.h2}>{tr('ws.rights', lang)}</Text>
          <Text style={styles.h2sub}>{tr('ws.rights.sub', lang)}</Text>
          <View style={styles.grid}>
            {RIGHTS.map(r => (
              <Pressable key={r.key} style={(s) => [styles.rightCard, focusRingStyle(s)]} onPress={() => askRight(r.key)} testID={`ws-${r.key}`} accessibilityRole="button" accessibilityLabel={tr(r.key, lang)}>
                <View style={styles.rightIcon}><Ionicons name={r.icon} size={18} color={UI_V22_S4 ? shieldColors.gold : c.darkGold} /></View>
                <Text style={styles.rightTxt} numberOfLines={3}>{tr(r.key, lang)}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        {!UI_V22_P8 && <>
        {/* Safety tools */}
        <View style={styles.section}>
          <Text style={styles.h2}>{tr('ws.tools', lang)}</Text>
          <ToolGrid>
            <ToolRow icon="people-outline" guideId="ws.circle" title={tr('ws.circle', lang)} sub={circleCount > 0 ? tr('ws.circle.sub.count', lang).replace('{n}', String(circleCount)) : tr('ws.circle.sub.empty', lang)} action={tr('ws.manage', lang)} onPress={() => router.push('/women/trusted-circle')} />
            <Divider />
            {/* v2.2 phase 8: this switch only stored ws_checkin_enabled on the
                device and nothing ever read it — removed with the flag on.
                "Head out safely" below is the real journey check-in. */}
            {!UI_V22_P8 && <>
            <View style={styles.toolRow}>
              <View style={styles.toolIcon}><Ionicons name="navigate-outline" size={20} color={UI_V22_S4 ? shieldColors.text : c.navy} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.toolTitle}>{tr('ws.checkin', lang)}</Text>
              </View>
              <Switch testID="ws-checkin-switch" accessibilityLabel={tr('ws.checkin', lang)} value={checkin} onValueChange={onCheckin} trackColor={{ true: (UI_V22_S4 ? shieldColors.lavenderBgDeep : c.navy), false: (UI_V22_S4 ? shieldColors.chipBg : c.surfaceTertiary) }} thumbColor="#fff" />
            </View>
            <Divider />
            </>}
            {lockerEnabled && (
              <ToolRow icon="lock-closed-outline" guideId="ws.locker" title={tr('ws.locker', lang)} sub={tr('ws.locker.sub.count', lang).replace('{n}', String(lockerCount))} action={tr('ws.open', lang)} onPress={() => router.push('/women/evidence-locker')} />
            )}
            <Divider />
            <ToolRow icon="mic-outline" title={tr('ws.code', lang)} sub={tr('ws.code.sub', lang)} action={tr('ws.setup', lang)} onPress={() => router.push('/women/code-phrase')} />
            {HEAD_OUT_ENABLED && <>
              <Divider />
              <ToolRow icon="navigate-outline" guideId="ws.headout" title="Head out safely" sub="Set a check-in timer before you leave" action="Set timer" onPress={() => router.push('/women/head-out')} />
            </>}
            {familyJourneyOn && <>
              <Divider />
              <ToolRow icon="people-circle-outline" title="Family Journey" sub="Plan a trip; your family hears what you choose" action="Plan" onPress={() => router.push('/family-journey')} />
            </>}
          </ToolGrid>
          <Pressable style={(s) => [styles.lessonRow, focusRingStyle(s)]} onPress={() => router.push('/women/panic-lesson')} accessibilityRole="button" accessibilityLabel="Learn the 20-second panic trigger for 112">
            <Ionicons name="school-outline" size={18} color={UI_V22_S4 ? shieldColors.gold : c.darkGold} />
            <Text style={styles.lessonTxt}>Learn the 20-second panic trigger for 112</Text>
            {lessonNew && <View style={styles.newBadge} testID="ws-lesson-new"><Text style={styles.newBadgeTxt}>{guideExtra(lang).newBadge}</Text></View>}
            <Ionicons name="chevron-forward" size={18} color={UI_V22_S4 ? shieldColors.textFaint : c.onSurfaceTertiary} />
          </Pressable>
        </View>

        </>}
        {/* Campus safety — S4 Campus Pilot Layer */}
        {CAMPUS_ENABLED && (
          <View style={styles.section}>
            <Text style={styles.h2}>Campus safety</Text>
            <Text style={styles.h2sub}>Resources for students and campus communities</Text>
            <ToolGrid>
              {UI_V22_P6 ? (
                <ToolRow icon="school-outline" title="Anti-Ragging helpline" sub="National helpline: 1800-180-5522" action="Open dialler"
                  onPress={async () => setCampusDialStatus(await openPhone('18001805522'))} />
              ) : (
                <ToolRow icon="school-outline" title="Anti-Ragging helpline" sub="National helpline: 1800-180-5522 (calling not yet active)" />
              )}
              <Divider />
              <ToolRow icon="briefcase-outline" title="POSH / Internal Complaints" sub="Your institution's Internal Complaints Committee (ICC)" action="How to find" onPress={() => router.push({ pathname: '/all-help', params: { q: 'POSH committee' } })} />
              <Divider />
              <ToolRow icon="shield-checkmark-outline" title="Campus security" sub="Contact your campus security office directly" action="Ask DHARA" onPress={() => router.push({ pathname: '/(tabs)', params: { draft: 'How do I contact campus security or file a complaint?', entry: Date.now().toString() } } as any)} />
            </ToolGrid>
            {UI_V22_P6 && !!campusDialStatus && (
              <Text testID="ws-campus-dial-status" style={styles.hlNote} accessibilityLiveRegion="polite" accessibilityRole="alert" selectable>{campusDialStatus}</Text>
            )}
            <View style={styles.lessonRow}>
              <Ionicons name="information-circle-outline" size={18} color={UI_V22_S4 ? shieldColors.gold : c.darkGold} />
              <Text style={styles.lessonTxt}>Campus security numbers vary by institution — check your campus app or notice boards</Text>
            </View>
          </View>
        )}

        {/* Talk to someone */}
        <View style={styles.section}>
          <Text style={styles.h2}>{tr('ws.talk', lang)}</Text>
          <Text style={styles.h2sub}>{tr(UI_V22_P6 ? 'ws.talk.sub.v22' : 'ws.talk.sub', lang)}</Text>
          {UI_V22_P6 ? (
            <>
              {/* 29 Dec 2026: 112 stands out as the red card; the
                  other helplines are rows with their full names. Every control
                  opens the dialler only (openPhone(), Outbound Guard); the
                  person presses call. The number stays selectable text. */}
              {shownHelplines.filter(h => h.num === '112').map(h => (
                <Pressable key={h.num} style={(s) => [styles.hlMain, s.pressed && styles.hlPressed, focusRingStyle(s)]} testID={`hl-${h.num}`}
                  onPress={async () => setDialStatus(await openPhone(h.num))}
                  accessibilityRole="button" accessibilityLabel={`${dialLabel(h.num)} — ${h.label}`} accessibilityHint={dialHint(h.num)}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.hlMainNum} selectable>{h.num}</Text>
                    <Text style={styles.hlMainLabel}>{h.label}</Text>
                  </View>
                  <View style={styles.hlMainCall}><Ionicons name="call" size={22} color={c.emergencyRed} /></View>
                </Pressable>
              ))}
              <View style={styles.hlList}>
                {shownHelplines.filter(h => h.num !== '112').map((h, i) => (
                  <Pressable key={h.num} style={(s) => [styles.hlRow, i > 0 && styles.hlRowLine, s.pressed && styles.hlPressed, focusRingStyle(s)]} testID={`hl-${h.num}`}
                    onPress={async () => setDialStatus(await openPhone(h.num))}
                    accessibilityRole="button" accessibilityLabel={`${dialLabel(h.num)} — ${h.label}`} accessibilityHint={dialHint(h.num)}>
                    <View style={styles.hlIcon}><Ionicons name={HELPLINE_ICONS[h.num] || 'help-buoy-outline'} size={20} color={UI_V22_S4 ? shieldColors.text : c.navy} /></View>
                    <View style={{ flex: 1 }}>
                      <View style={styles.hlNameLine}>
                        <Text style={styles.hlName}>{h.label}</Text>
                        {h.verified && <Ionicons name="checkmark-circle" size={14} color={UI_V22_S4 ? shieldColors.green : c.verifiedGreen} />}
                      </View>
                      <Text style={styles.hlNum} selectable>{h.num}</Text>
                    </View>
                    <View style={styles.hlCall}><Ionicons name="call" size={18} color="#fff" /></View>
                  </Pressable>
                ))}
              </View>
            </>
          ) : (
            <View style={styles.hlList}>
              {shownHelplines.map((h, i) => (
                <View key={h.num} style={[styles.hlRow, i > 0 && styles.hlRowLine]} testID={`hl-${h.num}`} accessibilityLabel={`${h.num} — ${h.label}. Calling not yet active.`}>
                  <Text style={[styles.hlName, { flex: 1 }]}>{h.label}</Text>
                  <Text style={styles.hlNum}>{h.num}</Text>
                </View>
              ))}
            </View>
          )}
          {UI_V22_P6 && !!dialStatus && (
            <Text testID="ws-dial-status" style={styles.hlNote} accessibilityLiveRegion="polite" accessibilityRole="alert" selectable>{dialStatus}</Text>
          )}
          <Text style={styles.hlNote} accessibilityRole="text">{UI_V22_P6 ? DIAL_LIST_NOTE : 'Tap-to-call is not yet active. Note the number and dial manually.'}</Text>
        </View>

        {/* Safety plan */}
        <View style={styles.section}>
          <View style={styles.planCard}>
            <View style={{ flex: 1 }}>
              <Text style={styles.planTitle}>{tr('ws.plan', lang)}</Text>
              <Text style={styles.planSub}>{tr('ws.plan.sub', lang)}</Text>
            </View>
            <Pressable style={(s) => [styles.planBtn, focusRingStyle(s)]} onPress={() => router.push('/women/safety-plan')} accessibilityRole="button" accessibilityLabel="Create my safety plan">
              <Text style={styles.planBtnTxt}>{tr('ws.start', lang)}</Text>
            </Pressable>
          </View>
        </View>
        </>
      </ScrollView>
      <ScreenGuide screen="shield" steps={SHIELD_GUIDE} scrollRef={gs.ref} scrollYRef={gs.y} />
    </>
  );

  if (UI_V22_S4) {
    return (
      <LinearGradient colors={shieldGradient.colors} start={shieldGradient.start} end={shieldGradient.end} style={styles.root}>
        {body}
      </LinearGradient>
    );
  }
  return <View style={styles.root}>{body}</View>;
}

// onPress is optional: when omitted, this renders as a plain, non-interactive
// row (no Pressable, no button role, no onPress) — used for the Anti-Ragging
// helpline row, which displays a number but must not be tappable until the
// app is live (SOS-numbers-inactive policy; calling stays off everywhere
// except through the explicit dialler consent flow this policy doesn't cover).
/** Flattens fragments so conditional groups of tools still count as tiles. */
function flattenTools(children: React.ReactNode): React.ReactElement[] {
  const out: React.ReactElement[] = [];
  React.Children.forEach(children, (ch) => {
    if (!React.isValidElement(ch)) return;
    if (ch.type === React.Fragment) out.push(...flattenTools((ch.props as any).children));
    else if (ch.type !== Divider) out.push(ch);
  });
  return out;
}

/**
 * Redesign v3, stage 6: the safety tools as a two-column grid of tiles (the
 * prototype's hub) instead of one long list card. Divider lines between the
 * old rows are dropped; an odd tile at the end takes the full width.
 */
function ToolGrid({ children }: { children: React.ReactNode }) {
  const tools = flattenTools(children);
  return (
    <View style={styles.toolGrid}>
      {tools.map((t, i) => (
        <View key={i} style={tools.length % 2 === 1 && i === tools.length - 1 ? styles.toolCellFull : styles.toolCell}>{t}</View>
      ))}
    </View>
  );
}

function ToolRow({ icon, title, sub, action, onPress, guideId }: { icon: any; title: string; sub: string; action?: string; onPress?: () => void; guideId?: string }) {
  const ref = guideId ? guideRef(guideId) : undefined;
  // Redesign v3, stage 6: each tool is a tile (icon, name, one line, action).
  const content = (
    <>
      <Ionicons name={icon} size={24} color={UI_V22_S4 ? shieldColors.text : c.navy} />
      <Text style={styles.toolTitle} numberOfLines={2}>{title}</Text>
      <Text style={styles.toolSub} numberOfLines={3}>{sub}</Text>
      {!!action && <Text style={styles.toolAction}>{action}</Text>}
    </>
  );
  if (!onPress) {
    return (
      <View ref={ref} style={styles.toolRow} testID={`ws-tool-${icon}`} accessibilityLabel={`${title}. ${sub}`}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      ref={ref}
      style={(s) => [styles.toolRow, focusRingStyle(s)]}
      testID={`ws-tool-${icon}`}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title} — ${action}`}
      accessibilityHint={sub}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: UI_V22_S4 ? 'transparent' : c.background },
  header: { backgroundColor: c.navy, paddingHorizontal: 16, paddingBottom: 18 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  hideBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.18)', paddingHorizontal: 10, height: 30, borderRadius: 15 },
  hideBtnTxt: { color: '#fff', fontFamily: theme.fonts.bodyBold, fontSize: 12 },
  quickExit: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#fff', paddingHorizontal: 12, height: 44, borderRadius: 22 },
  quickExitTxt: { color: c.navy, fontFamily: 'InterBold', fontSize: 12 },
  backBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 10 },
  shieldBox: { width: 52, height: 52, borderRadius: 14, backgroundColor: c.gold, alignItems: 'center', justifyContent: 'center' },
  title: { color: '#fff', fontFamily: theme.fonts.displayBold, fontSize: 22 },
  subtitle: { color: c.onNavyMuted, fontFamily: theme.fonts.body, fontSize: 12, marginTop: 2 },
  discreet: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 16, padding: 14, marginTop: 18 },
  discreetTitle: { color: '#fff', fontFamily: theme.fonts.bodyBold, fontSize: 13 },
  discreetSub: { color: c.onNavyMuted, fontFamily: theme.fonts.body, fontSize: 12, lineHeight: 16, marginTop: 2 },
  discreetHideBtn: { backgroundColor: c.gold, borderRadius: 12, minHeight: 40, minWidth: 64, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  pinLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8, paddingHorizontal: 4 },
  pinLineTxt: { color: 'rgba(255,255,255,0.75)', fontFamily: theme.fonts.body, fontSize: 12.5 },
  pinLineDot: { color: 'rgba(255,255,255,0.5)', fontSize: 12.5 },
  pinLineLink: { color: c.gold, fontFamily: theme.fonts.bodyBold, fontSize: 12.5 },
  discreetHideTxt: { color: c.navy, fontFamily: theme.fonts.bodyBold, fontSize: 14 },

  section: { paddingHorizontal: 16, marginTop: 18 },
  h2: { fontFamily: theme.fonts.displayBold, fontSize: 17, color: UI_V22_S4 ? shieldColors.text : c.ink },
  h2sub: { fontFamily: theme.fonts.body, fontSize: 12, color: UI_V22_S4 ? shieldColors.textMuted : c.muted, marginTop: 2, marginBottom: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12 },
  rightCard: UI_V22_S4
    ? { width: '47.5%', flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: shieldColors.cardBg, borderRadius: 14, borderWidth: 1, borderColor: shieldColors.cardBorder, padding: 12, minHeight: 54 }
    : { width: '47.5%', flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.surface, borderRadius: 14, borderWidth: 1, borderColor: c.lines, padding: 12, minHeight: 54 },
  rightIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: UI_V22_S4 ? shieldColors.goldBg : c.goldMuted, alignItems: 'center', justifyContent: 'center' },
  rightTxt: { flex: 1, fontFamily: theme.fonts.bodySemiBold, fontSize: 12, color: UI_V22_S4 ? shieldColors.text : c.ink },

  toolCard: UI_V22_S4
    ? { backgroundColor: shieldColors.cardBg, borderRadius: 18, borderWidth: 1, borderColor: shieldColors.cardBorder, paddingHorizontal: 16 }
    : { backgroundColor: c.surface, borderRadius: 18, borderWidth: 1, borderColor: c.lines, paddingHorizontal: 16 },
  toolGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 9, marginTop: 10 },
  toolCell: { width: '48.6%' },
  toolCellFull: { width: '100%' },
  toolRow: UI_V22_S4
    ? { flex: 1, gap: 3, backgroundColor: shieldColors.cardBg, borderRadius: 13, borderWidth: 1, borderColor: shieldColors.cardBorder, paddingVertical: 14, paddingHorizontal: 12, minHeight: 112 }
    : { flex: 1, gap: 3, backgroundColor: c.tileBg, borderRadius: 13, borderWidth: 1, borderColor: c.tileBorder, paddingVertical: 14, paddingHorizontal: 12, minHeight: 112 },
  toolIcon: { width: 40, height: 40, borderRadius: 11, backgroundColor: UI_V22_S4 ? shieldColors.chipBg : c.navySoft, alignItems: 'center', justifyContent: 'center' },
  toolTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 14, marginTop: 6, color: UI_V22_S4 ? shieldColors.text : c.ink },
  toolSub: { fontFamily: theme.fonts.body, fontSize: 12, lineHeight: 16, color: UI_V22_S4 ? shieldColors.textMuted : c.muted },
  toolAction: { fontFamily: theme.fonts.bodyBold, fontSize: 12, marginTop: 6, color: UI_V22_S4 ? shieldColors.gold : c.blue },

  hlMain: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: c.emergencyRed, borderRadius: 17, paddingVertical: 14, paddingHorizontal: 18, minHeight: 80 },
  hlMainNum: { fontFamily: theme.fonts.displayBold, fontSize: 30, lineHeight: 36, color: '#fff' },
  hlMainLabel: { fontFamily: theme.fonts.bodySemiBold, fontSize: 14, lineHeight: 19, color: '#fff' },
  hlMainCall: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  hlList: { marginTop: 12, borderRadius: 17, borderWidth: 1, backgroundColor: UI_V22_S4 ? shieldColors.cardBg : c.surface, borderColor: UI_V22_S4 ? shieldColors.cardBorder : c.lines },
  hlRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, minHeight: 66 },
  hlRowLine: { borderTopWidth: 1, borderTopColor: UI_V22_S4 ? shieldColors.divider : c.divider },
  hlPressed: { opacity: 0.8 },
  hlIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: UI_V22_S4 ? shieldColors.chipBg : c.navySoft, alignItems: 'center', justifyContent: 'center' },
  hlNameLine: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  hlName: { flexShrink: 1, fontFamily: theme.fonts.bodySemiBold, fontSize: 14, lineHeight: 19, color: UI_V22_S4 ? shieldColors.text : c.ink },
  hlCall: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.safeGreen, alignItems: 'center', justifyContent: 'center' },
  hlNum: { fontFamily: theme.fonts.displayBold, fontSize: 17, lineHeight: 23, color: UI_V22_S4 ? shieldColors.text : c.navy },
  hlNote: { marginTop: 10, fontFamily: theme.fonts.body, fontSize: 12, color: UI_V22_S4 ? shieldColors.textMuted : c.muted, lineHeight: 16 },
  newBadge: { backgroundColor: c.gold, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  newBadgeTxt: { fontSize: 11, fontWeight: '800', color: c.navy },
  lessonRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: UI_V22_S4 ? shieldColors.goldBg : c.goldMuted, borderRadius: 14, padding: 14, marginTop: 14 },
  lessonTxt: { flex: 1, fontFamily: theme.fonts.bodySemiBold, fontSize: 13, color: UI_V22_S4 ? shieldColors.text : c.ink },

  planCard: UI_V22_S4
    ? { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: shieldColors.goldBg, borderRadius: 18, borderWidth: 1, borderColor: shieldColors.tipBorder, padding: 18 }
    : { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: c.goldMuted, borderRadius: 18, borderWidth: 1, borderColor: c.goldSoft, padding: 18 },
  planTitle: { fontFamily: theme.fonts.displayBold, fontSize: 16, color: UI_V22_S4 ? shieldColors.text : c.ink },
  planSub: { fontFamily: theme.fonts.body, fontSize: 12, color: UI_V22_S4 ? shieldColors.textMuted : c.muted, marginTop: 4, lineHeight: 16 },
  planBtn: { backgroundColor: UI_V22_S4 ? shieldColors.lavenderBgDeep : c.navy, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 18 },
  planBtnTxt: { color: '#fff', fontFamily: theme.fonts.bodyBold, fontSize: 13 },

});
