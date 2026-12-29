import { onCircle } from '@/src/restore/changed';
import { circleStatus } from '@/src/trustedCircle/circleStore';
import { HomeMicOrb } from '@/src/home/HomeMicOrb';
import { HeadOutHomeCard } from '@/src/home/HeadOutHomeCard';
import { dayGreeting } from '@/src/home/headOutHomeState';
import { glassSurface } from '@/src/ui/glass';
import { getCircle } from '@/src/women/api';
import { useGuideScroll, ScreenGuide, type GuideStep } from '@/src/guide/ScreenGuide';
import { guideRef } from '@/src/guide/guideRegistry';
import { useFloatingBarSpace } from '@/src/ui/floatingTabBar';
import { ActivityIndicator, View, Text, ScrollView, Pressable, StyleSheet, useWindowDimensions, Platform } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { loadVisibleRecordings } from '@/src/women/evidenceStore';
import { setEvidenceAutoRecord, type EvidenceAutoAction } from '@/src/women/evidenceAutoRecord';
import { Ionicons } from '@expo/vector-icons';
import { isRtlLayout } from '@/src/lang/direction';
import { AppHeader, Panel, Body, Tile, TileGrid, Button, ButtonRow } from '@/src/ui/kit';
import { isCoverActive } from '@/src/women/coverState';
import { isShieldHiddenOnHome, onShieldHiddenChange } from '@/src/women/discreetHome';
import { useSizeClass } from '@/src/ui/useSizeClass';
import { useState, useEffect, useCallback, useRef } from 'react';
import { theme } from '@/src/theme';
import { UI_REVISION_V1 } from '@/src/designRevision';
import { focusRingStyle } from '@/src/a11yFocus';
import { useAuth } from '@/src/auth';
import { tr } from '@/src/ui18n';
import { useComplaints, isDraftReady, complaintTitle, complaintProgress } from '@/src/home/complaints';
import { useUserProfile } from '@/src/userProfile';
import { shieldOnHome } from '@/src/shieldFirst';
import { notificationCounts, onNotificationsChanged } from '@/src/notifications/api';
import { useFamilyJourneyEnabled } from '@/src/familyJourney/store';
import { UI_V22_P5_HOME, UI_V22_P8, UI_V22_HOME_SIMPLE } from '@/src/uiV22Flags';
import { COMING_SOON_ENABLED, LIVE_SWITCHES, comingSoonFeatures, isComingSoon } from '@/src/comingSoon/catalog';

/** Same gate as women-shield.tsx — when Head Out is off, fall back to the shield. */
const HEAD_OUT_ENABLED = process.env.EXPO_PUBLIC_SAFETY_SESSION_V1 === 'true';

const c = theme.colors;
/** Routes that belong to Women's Shield; hidden from Home after Discreet mode "Hide". */
const SHIELD_ROUTES = ['/women-shield', '/women/head-out', '/family-journey'];
const TRUSTED_CIRCLE_RECIPIENT = process.env.EXPO_PUBLIC_TRUSTED_CIRCLE_RECIPIENT === 'true';

/** COMING_SOON_V1: features that aren't live yet leave Help journeys and sit
 * under "Coming soon", where a tap opens the "We're building this" screen. */
const COMING_SOON = COMING_SOON_ENABLED ? comingSoonFeatures(LIVE_SWITCHES) : [];
const CONSUMER_SOON = COMING_SOON_ENABLED && isComingSoon('consumer', LIVE_SWITCHES);
const FAMILY_SOON = COMING_SOON_ENABLED && isComingSoon('family', LIVE_SWITCHES);

export default function Home() {
  const barSpace = useFloatingBarSpace();
  const size = useSizeClass();
  const router = useRouter();
  const { user, language, token } = useAuth();
  const lang = language.code;
  // 21 Dec 2026 (owner): the greeting no longer calls anyone "Guest".
  const firstName = user?.is_guest ? '' : (user?.name?.split(' ')[0] || '');
  const stateName = user?.state_name || '';
  const [hour, setHour] = useState(() => new Date().getHours());
  // People in her Trusted circle, for the chip in the profile card.
  const [circleCount, setCircleCount] = useState<number | null>(null);
  const { width } = useWindowDimensions();
  const isWide = Platform.OS === 'web' && width >= 1200;
  const [alertCount, setAlertCount] = useState(0);
  const { enabled: familyJourneyEnabled } = useFamilyJourneyEnabled();

  // 21 Dec 2026: the bell's number = new notifications + invitations waiting
  // (bell > Notifications). It was counted once when Home first opened; now
  // it refreshes whenever Home is shown, when a notification arrives or is
  // opened, and every minute while Home is on screen.
  const refreshAlertCount = useCallback(() => {
    if (TRUSTED_CIRCLE_RECIPIENT && token) notificationCounts(token).then((n) => setAlertCount(n.total));
  }, [token]);
  useEffect(() => onNotificationsChanged(refreshAlertCount), [refreshAlertCount]);
  useFocusEffect(useCallback(() => {
    refreshAlertCount();
    const t = setInterval(refreshAlertCount, 60000);
    return () => clearInterval(t);
  }, [refreshAlertCount]));

  // Same scope the Evidence Locker uses, re-read whenever Home is shown again.
  const lockerScope = user?.id || 'device';
  const [lockerCount, setLockerCount] = useState<number | null>(null);
  // Discreet mode "Hide" on the Women's Shield hub: every Shield entry point
  // leaves Home until the right PIN is entered (src/women/discreetHome.ts).
  const [shieldHidden, setShieldHidden] = useState(isShieldHiddenOnHome());
  const gs = useGuideScroll();
  useEffect(() => onShieldHiddenChange(setShieldHidden), []);
  useFocusEffect(useCallback(() => {
    let alive = true;
    const read = () => loadVisibleRecordings(lockerScope).then((rows) => { if (alive) setLockerCount(rows.length); }).catch(() => {});
    read();
    setShieldHidden(isShieldHiddenOnHome());
    setHour(new Date().getHours());
    // On a new install the circle arrives a moment after sign-in: until then
    // the chip stays away rather than saying "Add trusted person".
    const readCircle = () => getCircle().then((list) => {
      if (alive) setCircleCount(list.length || !token || user?.is_guest || !TRUSTED_CIRCLE_RECIPIENT || circleStatus() === 'ok' ? list.length : null);
    }).catch(() => {});
    void readCircle();
    const offCircle = onCircle(() => { void readCircle(); });
    // Leaving the locker mid-recording saves in the background; read again once that has finished.
    const later = setTimeout(read, 4000);
    return () => { alive = false; offCircle(); clearTimeout(later); };
  }, [lockerScope, token, user?.is_guest]));
  const lockerHint = lockerCount && !shieldHidden && !isCoverActive() ? `${lockerCount} saved` : 'Keep records private';
  const recordNowAt = useRef(0);
  const openLocker = (autoRecord?: EvidenceAutoAction) => {
    const now = Date.now();
    if (now - recordNowAt.current < 1500) return; // ignore a double tap
    recordNowAt.current = now;
    if (autoRecord) setEvidenceAutoRecord(autoRecord);
    router.push('/women/evidence-locker');
  };

  // Real case data — same source as the old Complaints screen
  // (GET /api/fir/sessions/:user_id) — replaces the hardcoded "File #2" sample.
  const { items: cases, loading: casesLoading } = useComplaints();
  const activeCase = cases.find((i) => !isDraftReady(i));
  const readyCase = !activeCase ? cases.find((i) => isDraftReady(i)) : undefined;
  const primaryCase = activeCase || readyCase || null;
  const primaryProgress = primaryCase ? complaintProgress(primaryCase) : null;
  const openCase = (item: typeof primaryCase) => {
    if (!item) return;
    router.push(
      isDraftReady(item)
        ? ({ pathname: '/fir-draft/result', params: { sessionId: item.session_id } } as any)
        : ({ pathname: '/fir-draft', params: { resumeId: item.session_id } } as any),
    );
  };

  const journeyProfileMap: Record<string, string[]> = {
    women:    ['/women-shield'],
    domestic: ['/women-shield'],
    cyber:    ['/fraud-checklist'],
    police:   ['/fir-draft'],
    motor:    ['/fir-draft'],
    consumer: ['/all-help'],
    rti:      ['/all-help'],
    labor:    ['/all-help'],
  };

  const { interests, primaryInterest: savedInterest, loaded } = useUserProfile();
  const shieldFirst = shieldOnHome(user, interests);
  // While the Shield is hidden, a women's-safety interest must not bring it
  // back through the "For you" card or the Try saying questions.
  const primaryInterest = shieldHidden && savedInterest && SHIELD_ROUTES.includes(savedInterest.route)
    ? null
    : savedInterest;
  const profileRoutes = primaryInterest ? (journeyProfileMap[primaryInterest.key] ?? []) : [];

  const journeys = [
    { key: 'engine.title', sub: 'Every way DHARA can write something for you', icon: 'construct-outline', route: '/engine', navy: true, isNew: true },
    ...(shieldFirst ? [{ key: 'j.shield',   sub: tr('all.shield.sub', lang), icon: 'shield-half', route: '/women-shield' }] : []),
    { key: 'j.missing',  sub: tr('all.missing.sub', lang),      icon: 'people-outline', route: '/missing' },
    { key: 'j.police',   sub: tr('all.police.sub', lang),        icon: 'ribbon-outline', route: '/fir-draft' },
    { key: 'j.visitor',  sub: tr('all.intlvisitor.sub', lang),       icon: 'globe-outline', route: '/visitor' },
    { key: 'j.cyber',    sub: tr('all.cyber.sub', lang),        icon: 'desktop-outline', route: '/fraud-checklist' },
    ...(CONSUMER_SOON ? [] : [{ key: 'j.consumer', sub: tr('all.consumer.sub', lang),     icon: 'cart-outline', route: '/all-help' }]),
    { key: 'j.voter',    sub: tr('all.voter.sub', lang),       icon: 'checkbox-outline', route: '/(tabs)/voter-roll' },
    // v2.2 phase 5b: with the flag on, this tile is dropped — the "All help"
    // link above the grid is the one way in, not two side by side.
    ...(UI_V22_P5_HOME ? [] : [{ key: 'home.allHelp', sub: '',   icon: 'apps-outline', route: '/all-help', allHelp: true }]),
    // UI_V22_HOME_SIMPLE: these two lose their cards in "For you right now",
    // so they become tiles here — the grid is where every other destination
    // already lives. Both keep their own gates, so a switched-off feature
    // does not gain an entry point.
    ...(UI_V22_HOME_SIMPLE && HEAD_OUT_ENABLED
      ? [{ key: 'j.headout', sub: 'Plan a safe check-in', icon: 'navigate-outline', route: '/women/head-out' }]
      : []),
    ...(UI_V22_HOME_SIMPLE && familyJourneyEnabled && !FAMILY_SOON
      ? [{ key: 'j.family', sub: 'Plan a trip. Family hear if you arrive, miss a check-in or need help', icon: 'people-circle-outline', route: '/family-journey' }]
      : []),
  ];

  const shownJourneys = shieldHidden ? journeys.filter((j) => !SHIELD_ROUTES.includes(j.route)) : journeys;

  // Promote profile-matching tiles right after the engine tile (position 1).
  const sortedJourneys = profileRoutes.length > 0
    ? [
        shownJourneys[0], // engine always first
        ...shownJourneys.slice(1).sort((a, b) => {
          const aMatch = profileRoutes.includes(a.route) ? -1 : 0;
          const bMatch = profileRoutes.includes(b.route) ? -1 : 0;
          return aMatch - bMatch;
        }),
      ]
    : shownJourneys;
  // 'engine.title' and 'j.*' are looked up in ui18n.ts; fall back to a plain
  // English label if a language pack hasn't added the key yet.
  const jLabel = (key: string) => (key === 'engine.title' ? 'Dhara Engine' : tr(key, lang));


  /**
   * v2.2 Home simplification (UI_V22_HOME_SIMPLE).
   *
   * "For you right now" was a horizontal shelf of fixed 280px cards. On a
   * 390px phone that leaves 76px of the next card showing — too much to read
   * as "swipe for more", too little to read as a card, so it looks broken,
   * and the floating buttons landed on top of exactly that fragment.
   *
   * With the flag on the section shows ONE full-width card: the thing to
   * resume. It does not auto-scroll. A card that says "step 1 of 6" is a task
   * someone came back to finish, and content that slides away while it is
   * being read takes control from the reader — worse in an app used under
   * stress, and it would need a pause control to meet WCAG 2.2.2 anyway.
   *
   * The Head out, Family Journey and interest cards move to the Help
   * journeys grid below, where every other destination already lives.
   */
  const forYouPrimaryCard = primaryCase && primaryProgress ? (
    <View style={[styles.forYouCard, UI_V22_HOME_SIMPLE && styles.forYouCardFull, { backgroundColor: c.navy }]}>
      <View style={styles.forYouTag}>
        <Ionicons name="time-outline" size={13} color={c.gold} />
        <Text style={styles.forYouTagTxt}>
          {isDraftReady(primaryCase) ? 'DRAFT READY' : `STEP ${primaryProgress.step} OF ${primaryProgress.total}`}
        </Text>
      </View>
      <Text style={styles.forYouTitle} numberOfLines={2}>{complaintTitle(primaryCase)}</Text>
      <Text style={styles.forYouBody} numberOfLines={2}>{primaryProgress.label}</Text>
      <Pressable style={styles.goldBtn} onPress={() => openCase(primaryCase)} testID="foryou-case-cta" accessibilityRole="button" accessibilityLabel={isDraftReady(primaryCase) ? 'View your complaint draft' : 'Continue your case'}>
        <Text style={styles.goldBtnTxt}>{isDraftReady(primaryCase) ? 'View draft' : 'Continue'}</Text>
      </Pressable>
    </View>
  ) : !casesLoading ? (
    <View style={[styles.forYouCard, UI_V22_HOME_SIMPLE && styles.forYouCardFull, { backgroundColor: c.navy }]}>
      <View style={styles.forYouTag}>
        <Ionicons name="add-circle-outline" size={13} color={c.gold} />
        <Text style={styles.forYouTagTxt}>GET STARTED</Text>
      </View>
      <Text style={styles.forYouTitle}>Start your first case</Text>
      <Text style={styles.forYouBody}>Tell DHARA what happened — we’ll help you draft a complaint, step by step.</Text>
      <Pressable style={styles.goldBtn} onPress={() => router.push('/engine')} testID="foryou-start-case" accessibilityRole="button" accessibilityLabel="Start your first case">
        <Text style={styles.goldBtnTxt}>Start</Text>
      </Pressable>
    </View>
  ) : null;

  /* Alerts bell (owner, 21 Dec 2026): in the navy header next to SOS, shown
     only to people who can receive trusted-circle alerts. */
  const alertsBell = (onNavy: boolean) => !TRUSTED_CIRCLE_RECIPIENT ? null : (
    <Pressable style={(state) => [styles.bellBtn, onNavy && styles.bellBtnNavy, focusRingStyle(state)]} hitSlop={4} onPress={() => router.push('/notifications' as any)} testID="home-alerts-bell" accessibilityRole="button" accessibilityLabel={alertCount > 0 ? `Notifications, ${alertCount} new` : 'Notifications'}>
      <Ionicons name="notifications-outline" size={19} color={onNavy ? '#FFFFFF' : c.navy} />
      {alertCount > 0 && (
        <View style={styles.bellBadge}><Text style={styles.bellBadgeTxt}>{alertCount > 9 ? '9+' : alertCount}</Text></View>
      )}
    </Pressable>
  );

  return (
    <View style={styles.root}>
      {/* Redesign v3, stage 3: the shared navy header (wordmark + SOS 112),
          fixed above the scroll. Wide web has the desktop frame instead. */}
      {!isWide && <AppHeader showBack={false} testID="home-header" sosGuideId="home.sos" right={alertsBell(true)} />}
      <ScrollView ref={gs.ref} onScroll={gs.onScroll} scrollEventThrottle={64} contentContainerStyle={{ paddingBottom: 28 + barSpace }} showsVerticalScrollIndicator={false}>
        {/* ── Greeting + voice ─────────────────────────── */}
        <View style={[styles.hero, { paddingHorizontal: size.margin }]}>
          {/* 21 Dec 2026 (owner, design B): one glass card for the person:
              greeting, name, language, state and Trusted circle. */}
          <View style={[styles.profileCard, glassSurface(0.62, 18)]} testID="home-profile-card">
            <View style={styles.profileTop}>
              <View style={styles.avatar} accessibilityElementsHidden importantForAccessibility="no">
                {firstName
                  ? <Text style={styles.avatarTxt}>{firstName.charAt(0).toUpperCase()}</Text>
                  : <Ionicons name="person" size={20} color={c.navy} />}
              </View>
              <View style={styles.profileWho}>
                <Text style={styles.dayGreeting} numberOfLines={1} testID="home-day-greeting">{tr(dayGreeting(hour), lang)}</Text>
                <Text style={[styles.greeting, { fontSize: size.title - 2 }]} numberOfLines={1} testID="home-greeting">
                  {firstName ? `${tr('home.greeting', lang)}${isRtlLayout() ? '،' : ','} ${firstName}` : tr('home.greeting', lang)}
                </Text>
              </View>
              {/* 21 Dec 2026 (owner): the alerts bell lives in the navy header.
                  Wide screens have no navy header, so it stays here for them. */}
              {isWide && alertsBell(false)}
            </View>
            <View style={styles.chipRow}>
              {/* 22 Nov (Vivek): language first. */}
              <Pressable style={(state) => [styles.chip, focusRingStyle(state)]} onPress={() => router.push('/language')} accessibilityRole="button" accessibilityLabel={`Change language, currently ${language.native}`} testID="home-language-pill">
                <Ionicons name="globe-outline" size={14} color={c.navy} />
                <Text style={styles.chipTxt} numberOfLines={1}>{language.native}</Text>
              </Pressable>
              <Pressable style={(state) => [styles.chip, focusRingStyle(state)]} onPress={() => router.push('/state' as any)} accessibilityRole="button" accessibilityLabel={stateName ? `Your state, ${stateName}. Tap to change` : 'Add your state'} testID="home-state-chip">
                <Ionicons name="location-outline" size={14} color={c.navy} />
                <Text style={styles.chipTxt} numberOfLines={1}>{stateName || 'Add your state'}</Text>
              </Pressable>
              {HEAD_OUT_ENABLED && !shieldHidden && !isCoverActive() && circleCount === null && !!token && (
                <Pressable style={(state) => [styles.chip, focusRingStyle(state)]} onPress={() => router.push('/women/trusted-circle')} accessibilityRole="button" accessibilityLabel="Loading your Trusted circle…" testID="home-circle-loading">
                  <ActivityIndicator size="small" color={c.navy} />
                  <Text style={styles.chipTxt} numberOfLines={1}>Trusted circle</Text>
                </Pressable>
              )}
              {HEAD_OUT_ENABLED && !shieldHidden && !isCoverActive() && circleCount !== null && (
                <Pressable style={(state) => [styles.chip, circleCount > 0 && styles.chipGreen, focusRingStyle(state)]} onPress={() => router.push('/women/trusted-circle')} accessibilityRole="button" accessibilityLabel={circleCount > 0 ? `${circleCount} in your Trusted circle` : 'Add a trusted person'} testID="home-circle-chip">
                  {circleCount > 0
                    ? <View style={styles.chipDot} />
                    : <Ionicons name="person-add-outline" size={14} color={c.navy} />}
                  <Text style={[styles.chipTxt, circleCount > 0 && styles.chipTxtGreen]} numberOfLines={1}>
                    {circleCount > 0 ? `${circleCount} in circle` : 'Add trusted person'}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>

          {/* Design E: only while a Head Out trip is on (and never while the
              Shield is hidden from Home or the privacy cover is up). */}
          <HeadOutHomeCard enabled={HEAD_OUT_ENABLED && !shieldHidden && !isCoverActive()} />

          <Pressable ref={guideRef('home.mic')} style={(state) => [styles.micBtn, size.short && styles.micBtnShort, focusRingStyle(state)]} onPress={() => router.push({ pathname: '/(tabs)', params: { autostartMic: Date.now().toString() } })} testID="home-mic" accessibilityRole="button" accessibilityLabel="Ask DHARA a question by voice">
            {/* Owner, 20 Dec: the Ask DHARA orb, coming closer and moving back. */}
            <HomeMicOrb size={size.short ? 128 : 156} iconSize={size.short ? 30 : 34} />
          </Pressable>
          <Text style={styles.holdTxt}>{tr('home.holdToSpeak', lang)}</Text>
          <View ref={guideRef('home.askActions')} collapsable={false} style={styles.askActions}>
            <Pressable style={(state) => [styles.askAction, focusRingStyle(state)]} onPress={() => router.push('/(tabs)')} testID="home-type-button" accessibilityRole="button" accessibilityLabel="Type your question instead">
              <Ionicons name="create-outline" size={18} color={c.navy} />
              <Text style={styles.askActionTxt}>{tr('home.type', lang)}</Text>
            </Pressable>
            <Pressable style={(state) => [styles.askAction, focusRingStyle(state)]} onPress={() => router.push('/scan')} testID="home-scan-button" accessibilityRole="button" accessibilityLabel="Scan a document">
              <Ionicons name="camera-outline" size={18} color={c.navy} />
              <Text style={styles.askActionTxt}>{tr('home.scan', lang)}</Text>
            </Pressable>
          </View>
        </View>

        {/* ── Women's Shield: the four safety tools, one tap from Home ── */}
        {!shieldHidden && (
        <View ref={guideRef('home.shield')} collapsable={false} style={{ paddingHorizontal: size.margin }}>
          <Panel tone="blue" testID="home-shield-panel">
            {/* Owner, 20 Dec: the title is one navy button into Women's Shield.
                30 Dec: for a man the same tools stand here without it. */}
            {!shieldFirst ? <Text style={styles.sectionTitle} accessibilityRole="header" testID="home-safety-title">Stay safe</Text> : (
            <Pressable
              ref={guideRef('home.shieldBtn')}
              style={(state) => [styles.shieldBtn, state.pressed && { opacity: 0.9 }, focusRingStyle(state)]}
              onPress={() => router.push('/women-shield')}
              testID="home-shield-button"
              accessibilityRole="button"
              accessibilityLabel="Open Women’s Shield. All safety tools, PIN protected."
            >
              <View style={styles.shieldBtnIcon}><Ionicons name="shield-checkmark" size={22} color={c.navy} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.shieldBtnTitle} maxFontSizeMultiplier={1.15} numberOfLines={1}>Women’s Shield</Text>
                <Text style={styles.shieldBtnSub} maxFontSizeMultiplier={1.15} numberOfLines={1}>Open all safety tools · PIN protected</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={c.gold} />
            </Pressable>
            )}
            <View style={{ height: 10 }} />
            <Body>Safe journeys, trusted people, your records and emergency help.</Body>
            <View style={{ height: 10 }} />
            <TileGrid columns={2} inset={32}>
              <Tile icon="navigate-outline" label="Head Out" hint="Plan a safe check-in" testID="home-tile-headout" onPress={() => router.push(HEAD_OUT_ENABLED ? '/women/head-out' : '/women-shield')} />
              <Tile icon="people-outline" label="Trusted Circle" hint="Choose your people" testID="home-tile-circle" onPress={() => router.push('/women/trusted-circle')} />
              <Tile icon="warning-outline" label="Emergency" hint="112 and other options" alert testID="home-tile-emergency" onPress={() => router.push('/emergency')} />
              <Tile icon="lock-closed-outline" label="Evidence Locker" hint={lockerHint} testID="home-tile-locker" onPress={() => openLocker()} />
            </TileGrid>
            <View style={{ height: 10 }} />
            {/* Opens the locker; recording starts only after the PIN is entered. */}
            <ButtonRow>
              <Button label="Record now" icon="mic-outline" full testID="home-record-evidence" accessibilityLabel="Record evidence now. Your locker PIN is asked first." onPress={() => openLocker('record')} />
              <Button label="Photo proof" icon="camera-outline" variant="outline" full testID="home-photo-evidence" accessibilityLabel="Take a photo as evidence. Your locker PIN is asked first." onPress={() => openLocker('photo')} />
            </ButtonRow>
            {shieldFirst && <View style={{ height: 10 }} />}
            {shieldFirst && <Button label="Open Women’s Shield" variant="outline" full testID="home-open-shield" onPress={() => router.push('/women-shield')} />}
          </Panel>
        </View>
        )}
        {/* Discreet mode: the way back without closing the app. Neutral words
            on purpose, so it never says what was hidden. */}
        {shieldHidden && (
          <View style={{ paddingHorizontal: size.margin }}>
            <Pressable
              style={(state) => [styles.showAllTools, focusRingStyle(state)]}
              onPress={() => router.push('/women-shield')}
              testID="home-show-all-tools"
              accessibilityRole="button"
              accessibilityLabel="Show all tools"
            >
              <Ionicons name="grid-outline" size={16} color={c.navy} />
              <Text style={styles.showAllToolsTxt}>Show all tools</Text>
            </Pressable>
          </View>
        )}

        {/* ── Try saying ───────────────────────────────── */}
        <View style={[styles.trySection, { paddingHorizontal: size.margin }]}>
          <Text style={styles.tryLabel}>{tr('home.trySaying', lang).toUpperCase()}</Text>
          {(primaryInterest
            ? primaryInterest.homeTryQuestions
            : ['home.try1', 'home.try2', 'home.try3'].map(k => tr(k, lang))
          ).map((q, idx) => (
            <Pressable
              key={idx}
              style={(state) => [styles.tryChip, focusRingStyle(state)]}
              accessibilityRole="button"
              accessibilityLabel={`Ask: ${q.replace(/^"|"$/g, '')}`}
              onPress={() => {
                const clean = q.replace(/^"|"$/g, '');
                router.push({ pathname: '/(tabs)', params: { draft: clean, entry: Date.now().toString() } } as any);
              }}
            >
              <Ionicons name="chatbubble-ellipses-outline" size={15} color={c.blue} />
              <Text style={styles.tryChipTxt}>{q}</Text>
            </Pressable>
          ))}

          {/* ── Onboarding nudge for users who haven't set interests yet ── */}
          {/* UI_V22_HOME_SIMPLE: this belongs on Me, where the interests it
              asks for actually live. */}
          {!UI_V22_HOME_SIMPLE && loaded && interests.length === 0 && (
            <Pressable
              style={styles.onboardCard}
              onPress={() => router.push('/(tabs)/me')}
              testID="home-onboarding-card"
              accessibilityRole="button"
              accessibilityLabel="Set your interests on the Me tab to personalize suggestions"
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.onboardTitle}>What matters to you?</Text>
                <Text style={styles.onboardBody}>
                  Pick your interests on the Me tab and DHARA will personalize these suggestions for you.
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={c.navy} />
            </Pressable>
          )}
        </View>

        {/* ── For you right now ────────────────────────── */}
        <View style={styles.section}>
          <View style={styles.sectionTitleRow}>
            <Ionicons name="sparkles" size={18} color={c.darkGold} />
            <Text style={styles.sectionTitle}>{tr('home.forYou', lang)}</Text>
          </View>
        </View>
        {UI_V22_HOME_SIMPLE ? (
          <View style={styles.shelfSingle}>{forYouPrimaryCard}</View>
        ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelf}>
          {forYouPrimaryCard}
          {!shieldHidden && (
          <View style={[styles.forYouCard, styles.forYouCardLight]}>
            <View style={styles.forYouTag}>
              <Ionicons name="navigate-outline" size={13} color={c.darkGold} />
              <Text style={[styles.forYouTagTxt, { color: c.darkGold }]}>TONIGHT</Text>
            </View>
            {/* v2.2 phase 8: one name for the journey feature. */}
            <Text style={[styles.forYouTitle, { color: c.ink }]}>{UI_V22_P8 ? 'Head out safely' : 'Heading out?'}</Text>
            <Text style={[styles.forYouBody, { color: c.muted }]}>{UI_V22_P8 ? 'Set a check-in timer before you leave.' : 'Start a safe-journey check-in with your trusted circle.'}</Text>
            <Pressable
              style={styles.navyBtn}
              onPress={() => router.push(HEAD_OUT_ENABLED ? '/women/head-out' : '/women-shield')}
              testID="home-heading-out-start"
              accessibilityRole="button"
              accessibilityLabel={UI_V22_P8 ? 'Open Head out safely' : 'Start a safe journey check-in'}
            >
              <Text style={styles.navyBtnTxt}>Start</Text>
            </Pressable>
          </View>
          )}

          {/* ── Family Journey (Phase 1 preview) — hidden when switched off ── */}
          {familyJourneyEnabled && !FAMILY_SOON && !shieldHidden && (
            <Pressable
              style={[styles.forYouCard, styles.forYouCardLight]}
              onPress={() => router.push('/family-journey')}
              testID="home-family-journey-card"
              accessibilityRole="button"
              accessibilityLabel="Open Family Journey"
            >
              <View style={styles.forYouTag}>
                <Ionicons name="people-outline" size={13} color={c.darkGold} />
                <Text style={[styles.forYouTagTxt, { color: c.darkGold }]}>NEW</Text>
              </View>
              <Text style={[styles.forYouTitle, { color: c.ink }]}>Family Journey</Text>
              <Text style={[styles.forYouBody, { color: c.muted }]} numberOfLines={3}>
                Plan a trip and choose who in your family is told when you arrive, miss a check-in or ask for help.
              </Text>
              <View style={styles.navyBtn}>
                <Text style={styles.navyBtnTxt}>Open</Text>
              </View>
            </Pressable>
          )}

          {/* ── Profile-specific card — changes with user interest ─── */}
          {primaryInterest && (
            <Pressable
              style={[styles.forYouCard, { backgroundColor: primaryInterest.bgColor, borderWidth: 1.5, borderColor: primaryInterest.color + '40' }]}
              onPress={() => router.push(primaryInterest.forYouCard.route as any)}
              testID="home-profile-foryou-card"
              accessibilityRole="button"
              accessibilityLabel={primaryInterest.forYouCard.title}
            >
              <View style={styles.forYouTag}>
                <Text style={[styles.forYouTagTxt, { color: primaryInterest.color }]}>
                  {primaryInterest.forYouCard.tag}
                </Text>
              </View>
              <Text style={[styles.forYouTitle, { color: c.ink }]} numberOfLines={2}>
                {primaryInterest.forYouCard.title}
              </Text>
              <Text style={[styles.forYouBody, { color: c.muted }]} numberOfLines={3}>
                {primaryInterest.forYouCard.body}
              </Text>
              <View style={[styles.navyBtn, { backgroundColor: primaryInterest.color }]}>
                <Text style={styles.navyBtnTxt}>{primaryInterest.forYouCard.cta}</Text>
              </View>
            </Pressable>
          )}
        </ScrollView>
        )}

        {/* ── Help journeys ────────────────────────────── */}
        <View style={styles.section}>
          <View style={styles.rowBetween}>
            <View>
              <Text style={styles.h2}>{tr('home.journeys', lang)}</Text>
              <Text style={styles.h2sub}>{tr('home.journeysSub', lang)}</Text>
            </View>
            <Pressable onPress={() => router.push('/all-help')} accessibilityRole="button" accessibilityLabel="See all help journeys" hitSlop={UI_REVISION_V1 ? { top: 14, bottom: 14, left: 10, right: 10 } : undefined}>
              <Text style={styles.link}>{tr('home.allHelp', lang)}</Text>
            </Pressable>
          </View>
          <View style={styles.grid}>
            {sortedJourneys.map(j => {
              const isForYou = profileRoutes.includes(j.route);
              return (
                <Pressable
                  key={j.key}
                  style={(state) => [styles.tile, j.navy && styles.tileNavy, isForYou && styles.tileForYou, focusRingStyle(state)]}
                  onPress={() => router.push(j.route as any)}
                  testID={`journey-${j.key}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${jLabel(j.key)}`}
                >
                  {j.isNew && <View style={styles.newBadge}><Text style={styles.newTxt}>{tr('common.new', lang)}</Text></View>}
                  {isForYou && !j.isNew && (
                    <View style={styles.forYouBadge}><Text style={styles.forYouBadgeTxt}>FOR YOU</Text></View>
                  )}
                  <Ionicons name={j.icon as any} size={26} color={j.navy ? c.gold : isForYou ? primaryInterest?.color ?? c.navy : c.navy} />
                  <Text style={[styles.tileTitle, j.navy && { color: '#fff' }, isForYou && { color: primaryInterest?.color ?? c.ink }]} numberOfLines={2}>{jLabel(j.key)}</Text>
                  <Text style={[styles.tileSub, j.navy && { color: c.onNavyMuted }]} numberOfLines={3}>{j.sub}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* ── Coming soon (COMING_SOON_V1) ─────────────────── */}
        {COMING_SOON.length > 0 && (
          <View style={styles.section} testID="home-coming-soon">
            <View style={styles.rowBetween}>
              <View>
                <Text style={styles.h2}>Coming soon</Text>
                <Text style={styles.h2sub}>We're still building these. Tap one to take a peek.</Text>
              </View>
            </View>
            <View style={styles.grid}>
              {COMING_SOON.map((f) => (
                <Pressable
                  key={f.key}
                  style={(state) => [styles.tile, focusRingStyle(state)]}
                  onPress={() => router.push({ pathname: '/coming-soon', params: { feature: f.key } } as any)}
                  testID={`coming-soon-${f.key}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${f.name}, coming soon`}
                >
                  <View style={styles.soonBadge}><Text style={styles.soonTxt}>SOON</Text></View>
                  <Ionicons name={f.icon as any} size={26} color={c.navy} />
                  <Text style={styles.tileTitle} numberOfLines={2}>{f.name}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {/* ── Rights-reminder banner ───────────────────────────── */}
        {/* DHARA-B024: removed placeholder legal text; replaced with a
            neutral, non-legal message per the acceptance criteria (no
            specific legal claim is asserted here). */}
        {/* UI_V22_HOME_SIMPLE: the Rights tab is one tap away and says this
            better than a banner can. */}
        {!UI_V22_HOME_SIMPLE && (
        <Pressable style={styles.verified} onPress={() => router.push('/(tabs)/rights')} testID="rights-reminder-banner" accessibilityRole="button" accessibilityLabel="Learn about your rights">
          <Ionicons name="shield-checkmark" size={20} color={c.verifiedGreen} />
          <Text style={styles.verifiedTxt}>
            {primaryInterest
              ? `${primaryInterest.chatSubline} — tap to explore your rights.`
              : 'Your rights are protected under Indian law — tap to learn more.'}
          </Text>
          <Ionicons name="chevron-forward" size={16} color={c.muted} />
        </Pressable>
        )}

        {/* ── My files preview ─────────────────────────── */}
        {/* v2.2 phase 5b: with the flag on, the empty card ("No cases yet —
            tap to start your first complaint") is hidden; "Start your first
            case" in "For you right now" is the one start action. The section
            shows as soon as a case exists. */}
        {/* UI_V22_HOME_SIMPLE: dropped. With P5_HOME on it only renders when
            a case exists — and then it repeats the resume card directly
            above it, title and step and all, while the Files tab is one tap
            away. */}
        {!UI_V22_HOME_SIMPLE && (!UI_V22_P5_HOME || (primaryCase && primaryProgress)) && (
        <View style={styles.section}>
          <View style={styles.rowBetween}>
            <Text style={styles.h2}>{tr('home.myFiles', lang)}</Text>
            <Pressable onPress={() => router.push('/(tabs)/myfiles')} accessibilityRole="button" accessibilityLabel="See all your files" hitSlop={UI_REVISION_V1 ? { top: 14, bottom: 14, left: 10, right: 10 } : undefined}><Text style={styles.link}>{tr('home.seeAll', lang)}</Text></Pressable>
          </View>
          {primaryCase && primaryProgress ? (
            <Pressable style={styles.fileCard} onPress={() => router.push('/(tabs)/myfiles')} testID="home-myfiles-preview" accessibilityRole="button" accessibilityLabel={`Open your file, ${complaintTitle(primaryCase)}`}>
              <View style={styles.fileIcon}><Ionicons name="lock-closed-outline" size={20} color={c.darkGold} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.fileTitle} numberOfLines={1}>{complaintTitle(primaryCase)}</Text>
                <Text style={styles.fileSub}>
                  {isDraftReady(primaryCase) ? 'Draft ready' : `${primaryProgress.label} · Step ${primaryProgress.step} of ${primaryProgress.total}`}
                </Text>
                {!isDraftReady(primaryCase) && (
                  <View style={styles.progressTrack}>
                    <View style={[styles.progressFill, { width: `${(primaryProgress.step / primaryProgress.total) * 100}%` }]} />
                  </View>
                )}
              </View>
              <Ionicons name="chevron-forward" size={20} color={c.onSurfaceTertiary} />
            </Pressable>
          ) : (
            <Pressable style={styles.fileCard} onPress={() => router.push('/engine')} testID="home-myfiles-empty" accessibilityRole="button" accessibilityLabel="Start your first complaint">
              <View style={styles.fileIcon}><Ionicons name="add-outline" size={20} color={c.darkGold} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.fileTitle}>{casesLoading ? 'Loading your cases…' : 'No cases yet'}</Text>
                <Text style={styles.fileSub}>{casesLoading ? ' ' : 'Tap to start your first complaint'}</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={c.onSurfaceTertiary} />
            </Pressable>
          )}
        </View>
        )}

        {/* ── Know your rights ─────────────────────────── */}
        <View style={{ paddingHorizontal: size.margin, marginTop: 8 }}>
          <Panel title="Know your rights" testID="home-rights-panel">
            <Body>Understand your next steps from official sources.</Body>
            <View style={{ height: 10 }} />
            <Button label="Explore rights and next steps" full testID="home-rights-cta" onPress={() => router.push('/(tabs)/rights')} />
          </Panel>
        </View>
      </ScrollView>
      <ScreenGuide
        screen="home"
        steps={HOME_GUIDE}
        scrollRef={gs.ref}
        scrollYRef={gs.y}
        // Batch A (20 Dec 2026): the last box offers "Try it", which opens
        // Ask with the mic on (the Ask guide waits for the next visit).
        onTryIt={() => router.push({ pathname: '/(tabs)', params: { autostartMic: Date.now().toString(), fromTour: '1' } })}
      />
    </View>
  );
}

// Screen guide, first open after install (owner, 20 Dec 2026). The Shield
// step drops out by itself in Discreet mode (the panel isn't drawn).
// Batch A: 3 boxes. Type/Scan is folded into the mic box; the menu bar and
// Ask tab get a one-line tip on Rights, My files and Me instead.
const HOME_GUIDE: GuideStep[] = [
  { target: 'home.sos', key: 'h1' },
  { target: 'home.mic', key: 'h2', body: 'mic' },
  // Rings just the navy Shield button so the box has room above it.
  { target: 'home.shieldBtn', key: 'h4' },
];

const styles = StyleSheet.create({
  shieldBtn: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.navy, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 14, minHeight: 60 },
  shieldBtnIcon: { width: 38, height: 38, borderRadius: 10, backgroundColor: c.gold, alignItems: 'center', justifyContent: 'center' },
  shieldBtnTitle: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  shieldBtnSub: { color: 'rgba(255,255,255,0.78)', fontSize: 12.5, marginTop: 2 },
  root: { flex: 1, backgroundColor: c.background },
  hero: { paddingTop: 16, paddingBottom: 6 },
  profileCard: { borderRadius: 26, padding: 14 },
  profileTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: c.gold, borderWidth: 2, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  avatarTxt: { fontFamily: theme.fonts.displayBold, fontSize: 19, color: c.navy },
  profileWho: { flex: 1, minWidth: 0 },
  dayGreeting: { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 12 },
  // Touch targets stay 44+ tall through hitSlop-free padding (36 visual + row gap).
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 36, paddingHorizontal: 11, borderRadius: 999, backgroundColor: 'rgba(11,29,58,0.06)', maxWidth: 170 },
  chipGreen: { backgroundColor: '#E6F5EC' },
  chipTxt: { color: c.navy, fontFamily: theme.fonts.bodySemiBold, fontSize: 12.5, flexShrink: 1 },
  chipTxtGreen: { color: c.verifiedGreen },
  chipDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.verifiedGreen },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // Touch targets stay 48 tall (hitSlop makes up the visual 36).
  bellBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.paper, borderWidth: 1, borderColor: c.outlineBorder, alignItems: 'center', justifyContent: 'center' },
  bellBtnNavy: { backgroundColor: 'rgba(255,255,255,0.14)', borderColor: 'rgba(255,255,255,0.28)', marginRight: 4 },
  bellBadge: { position: 'absolute', top: -2, right: -2, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: c.error, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  bellBadgeTxt: { color: '#fff', fontFamily: theme.fonts.bodyBold, fontSize: 9 },
  greeting: { color: c.ink, fontFamily: theme.fonts.displayBold, fontSize: 25 },

  // The prototype's gold voice button: pale ring, gold core.
  micBtn: { alignSelf: 'center', alignItems: 'center', justifyContent: 'center', borderRadius: 90, marginTop: 22, marginBottom: 6 },
  micBtnShort: { marginTop: 16 },
  holdTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: c.ink, textAlign: 'center' },
  askActions: { flexDirection: 'row', gap: 9, marginTop: 14 },
  askAction: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: c.paper, borderWidth: 1, borderColor: c.outlineBorder, borderRadius: 12 },
  askActionTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.navy },
  trySection: { marginTop: 10 },
  showAllTools: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 10, backgroundColor: c.paper, borderWidth: 1, borderStyle: 'dashed', borderColor: c.outlineBorder, borderRadius: 12 },
  showAllToolsTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.navy },
  tryLabel: { fontFamily: theme.fonts.bodyBold, fontSize: 12, color: c.goldText, letterSpacing: 1, marginBottom: 8 },
  tryChip: { flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 48, backgroundColor: c.paper, borderWidth: 1, borderColor: c.lines, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 8 },
  tryChipTxt: { flex: 1, fontFamily: theme.fonts.body, fontSize: 13, lineHeight: 18, color: c.ink },

  section: { paddingHorizontal: 16, marginTop: 18 },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionTitle: { fontFamily: theme.fonts.displayBold, fontSize: 19, color: c.ink },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 14 },
  h2: { fontFamily: theme.fonts.displayBold, fontSize: 19, color: c.ink },
  h2sub: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, marginTop: 2 },
  link: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: c.navy },

  shelf: { paddingHorizontal: 16, paddingTop: 14, gap: 14 },
  // UI_V22_HOME_SIMPLE: one card, full width, no horizontal scroll, so
  // nothing is ever clipped mid-card at 390px.
  shelfSingle: { paddingHorizontal: 16, paddingTop: 14 },
  forYouCard: { width: 280, borderRadius: 17, padding: 16, justifyContent: 'space-between', minHeight: 170 },
  forYouCardFull: { width: '100%' },
  forYouCardLight: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.lines },
  forYouTag: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  forYouTagTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 12, color: c.gold, letterSpacing: 1 },
  forYouTitle: { fontFamily: theme.fonts.displayBold, fontSize: 16, color: '#fff' },
  forYouBody: { fontFamily: theme.fonts.body, fontSize: 12, color: c.onNavyMuted, marginTop: 6, marginBottom: 12 },
  // UI-revision pilot: paddingVertical 11 (~43px effective height) was below the 48px minimum.
  goldBtn: { backgroundColor: c.gold, borderRadius: 12, paddingVertical: UI_REVISION_V1 ? 14 : 11, alignItems: 'center', alignSelf: 'flex-start', paddingHorizontal: 18 },
  goldBtnTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: c.navy },
  navyBtn: { backgroundColor: c.navy, borderRadius: 12, paddingVertical: UI_REVISION_V1 ? 14 : 11, alignItems: 'center', alignSelf: 'flex-start', paddingHorizontal: 18 },
  navyBtnTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: '#fff' },

  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 9 },
  tile: { width: '48%', backgroundColor: c.tileBg, borderRadius: 13, borderWidth: 1, borderColor: c.tileBorder, paddingVertical: 14, paddingHorizontal: 12, gap: 4, minHeight: 100 },
  tileNavy: { backgroundColor: c.navy, borderColor: c.navy },
  tileForYou: { borderWidth: 2, borderColor: c.navy + '30' },
  tileTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: c.ink, marginTop: 4 },
  tileSub: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted },
  newBadge: { position: 'absolute', top: 12, right: 12, backgroundColor: c.goldSoft, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
  newTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 11, color: c.darkGold, letterSpacing: 0.5 },
  soonBadge: { position: 'absolute', top: 12, right: 12, backgroundColor: c.gold, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
  soonTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 11, color: c.navy, letterSpacing: 0.5 },
  forYouBadge: { position: 'absolute', top: 12, right: 12, backgroundColor: c.navy, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  forYouBadgeTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 8, color: '#fff', letterSpacing: 0.5 },

  onboardCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.blueBg, borderRadius: 13, borderWidth: 1, borderColor: c.blueBorder, padding: 16, marginTop: 12, width: '100%' },
  onboardTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: c.ink, marginBottom: 3 },
  onboardBody: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, lineHeight: 17 },

  verified: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.successSoft, marginHorizontal: 20, marginTop: 18, borderRadius: 14, padding: 14 },
  verifiedTxt: { flex: 1, fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, lineHeight: 16 },
  verifiedWhy: { fontFamily: theme.fonts.bodyBold, fontSize: 12, color: c.verifiedGreen, textDecorationLine: 'underline' },

  fileCard: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: c.lines, padding: 16 },
  fileIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: c.goldMuted, alignItems: 'center', justifyContent: 'center' },
  fileTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.ink },
  fileSub: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, marginTop: 2 },
  progressTrack: { height: 6, borderRadius: 3, backgroundColor: c.surfaceTertiary, marginTop: 8, overflow: 'hidden' },
  progressFill: { height: 6, borderRadius: 3, backgroundColor: c.gold },
});
