import { useFloatingBarSpace } from '@/src/ui/floatingTabBar';
import { useState, useEffect } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, Image, Platform } from 'react-native';
import { shareExternal } from '@/src/outbound';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { GuestAccountButton, GUEST_EMAIL_TEXT, GUEST_SIGN_OUT_TEXT } from '@/src/components/GuestAccountButton';
import { VOICE_SAFETY_ENABLED } from '@/src/safety/handsFreeState';
import { useAuth } from '@/src/auth';
import { crossAlert } from '@/src/utils/crossAlert';
import { tr } from '@/src/ui18n';
import { SOSButton } from '@/src/components/SOSButton';
import { INTERESTS, useUserProfile, type ProfileInterest } from '@/src/userProfile';
import { getPhotoViewToken } from '@/src/trustedCircle/api';
import { useFamilyJourneyEnabled } from '@/src/familyJourney/store';
import { ADVOCATE_MODE_ENABLED } from '@/src/advocateMode/flags';
import { API_BASE } from '@/src/apiBase';
// NF-UI-REV-06 (Group F, DHARA UI Revision v2.2.1): visible keyboard-focus
// ring only — this screen's touch targets/contrast/a11y labels were already
// compliant. No logic changes.
import { focusRingStyle } from '@/src/a11yFocus';
import * as Clipboard from 'expo-clipboard';
import { inviteMessage } from '@/src/referral';
import { MessageLanguageSheet } from '@/src/components/MessageLanguage';
import { loadWords } from '@/src/lang/lists';
import { startingMessageLanguage, type MessageLanguage } from '@/src/messageLanguage';
import { TourMenu } from '@/src/guide/TourMenu';
import { FirstTip } from '@/src/guide/FirstTip';

const c = theme.colors;

// No paid plan for now: nothing about Pro is shown unless this is switched on.
const PRO_UPGRADE_ENABLED = process.env.EXPO_PUBLIC_PRO_UPGRADE_ENABLED === 'true';

export default function Me() {
  const barSpace = useFloatingBarSpace();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, token, language, logout } = useAuth();
  const lang = language.code;
  const name = user?.name || tr('me.guest', lang);
  const { interests, saveInterests, loaded } = useUserProfile();
  const { enabled: familyJourneyEnabled } = useFamilyJourneyEnabled();
  const [selected, setSelected] = useState<ProfileInterest[]>([]);
  const [limitHint, setLimitHint] = useState(false); // tapped a 4th topic
  const [viewToken, setViewToken] = useState<string | null>(null);
  useEffect(() => { if (loaded) setSelected(interests); }, [loaded, interests]);
  useEffect(() => { if (token && user?.photo_url) getPhotoViewToken(token).then(setViewToken); }, [token, user?.photo_url]);
  const [idCopied, setIdCopied] = useState(false);
  const copyDharaId = async () => {
    if (!user?.dhara_id) return;
    try { await Clipboard.setStringAsync(user.dhara_id); } catch { return; }
    setIdCopied(true);
    setTimeout(() => setIdCopied(false), 2000);
  };
  // Referrals (Dec 2026): invite link with your Dhara ID + how many joined.
  const [invite, setInvite] = useState<{ invite_link?: string | null; joined?: number } | null>(null);
  const [inviteNote, setInviteNote] = useState<string | null>(null);
  useEffect(() => {
    if (!token || !user?.dhara_id || user?.is_guest) return;
    fetch(`${API_BASE}/api/referrals/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null)).then(setInvite).catch(() => {});
  }, [token, user?.dhara_id, user?.is_guest]);
  // Owner, 20 Dec 2026: "Take the app tour". Batch A: a small menu to
  // replay one part (or Everything) instead of every guide at once.
  const [tourOpen, setTourOpen] = useState(false);
  // 24 Dec 2026: ask which language the friend reads before sharing.
  const [inviteAsk, setInviteAsk] = useState(false);
  const shareInvite = async (language: MessageLanguage) => {
    setInviteAsk(false);
    if (!user?.dhara_id || !invite?.invite_link) return;
    await loadWords(language);
    const message = inviteMessage(user.dhara_id, invite.invite_link, language);
    // iPhones cannot open the share sheet while another sheet is closing.
    if (Platform.OS === 'ios') await new Promise((done) => setTimeout(done, 450));
    try {
      await shareExternal({ message });
    } catch {
      // Browsers without a share sheet: copy the invite instead.
      try { await Clipboard.setStringAsync(message); setInviteNote('Invite copied'); setTimeout(() => setInviteNote(null), 2500); } catch {}
    }
  };
  // A guest's questions cannot be brought back, so ask first (same words as Settings).
  const signOut = async () => {
    const go = async () => { await logout(); router.replace('/login'); };
    if (!user?.is_guest) return go();
    crossAlert('Sign out?', GUEST_SIGN_OUT_TEXT, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => { void go(); } },
    ]);
  };
  const photoSrc = user?.photo_url && viewToken ? `${API_BASE}${user.photo_url}&token=${viewToken}` : null;

  const rows: { icon: any; key: string; label?: string; value?: string; route?: string; action?: () => void }[] = [
    { icon: 'person-outline', key: 'me.editProfile', route: '/edit-profile?from=me' },
    { icon: 'people-outline', key: 'me.trustedCircle', route: '/women/trusted-circle?from=me' },
    // Voice safety (18 Dec 2026): the same Safety phrases screen as Women's
    // Shield, so everyone can find the opt-in, not only Shield users.
    ...(VOICE_SAFETY_ENABLED
      ? [{ icon: 'mic-outline' as any, key: 'me.safetyPhrase', route: '/women/code-phrase?from=me' }]
      : []),
    ...(invite?.invite_link
      ? [{ icon: 'gift-outline' as any, key: 'me.invite', label: 'Invite friends', value: inviteNote ?? `${invite.joined ?? 0} joined`, action: () => setInviteAsk(true) }]
      : []),
    ...(familyJourneyEnabled
      ? [{ icon: 'navigate-outline' as any, key: 'me.familyJourney', value: undefined, route: '/family-journey?from=me' }]
      : []),
    { icon: 'notifications-outline', key: 'me.notifications', route: '/notifications?from=me' },
    { icon: 'shield-checkmark-outline', key: 'me.privacy', route: '/settings/data-privacy?from=me' },
    { icon: 'globe-outline', key: 'me.language', value: language.native, route: '/language?from=me' },
    { icon: 'help-buoy-outline', key: 'me.help', route: '/help-support?from=me' },
    { icon: 'compass-outline', key: 'me.tour', action: () => setTourOpen(true) },
    { icon: 'location-outline', key: 'me.state', value: user?.state_name || 'Add your state', route: '/state?from=me' },
    { icon: 'chatbubbles-outline', key: 'me.history', route: '/(tabs)/history?from=me' },
    { icon: 'bookmark-outline', key: 'me.saved', route: '/(tabs)/saved?from=me' },
    // B-97: advocate/lawyer features are hidden for Wave 1 per D-14.
    ...(ADVOCATE_MODE_ENABLED ? [{ icon: 'briefcase-outline' as any, key: 'me.advocate', route: '/(tabs)/advocate' }] : []),
    { icon: 'settings-outline', key: 'me.settings', route: '/(tabs)/settings?from=me' },
  ];

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 16, paddingHorizontal: 16, paddingBottom: 32 + barSpace }} showsVerticalScrollIndicator={false}>
        <Text style={styles.title}>{tr('me.title', lang)}</Text>
        <FirstTip name="me" text="tipMe" flush />

        <View style={styles.profile}>
          <Pressable onPress={() => router.push('/edit-profile?from=me' as any)} testID="me-avatar" style={(s) => [focusRingStyle(s)]} accessibilityRole="button" accessibilityLabel="Edit profile photo">
            {photoSrc ? (
              <Image source={{ uri: photoSrc }} style={styles.avatarImg} />
            ) : (
              <View style={styles.avatar}><Text style={styles.avatarTxt}>{name.charAt(0).toUpperCase()}</Text></View>
            )}
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{name}</Text>
            {user?.dhara_id ? (
              <Pressable
                onPress={copyDharaId}
                style={(st) => [styles.idPill, focusRingStyle(st)]}
                testID="me-dhara-id"
                accessibilityRole="button"
                accessibilityLabel={`Your Dhara ID is ${user.dhara_id.split('').join(' ')}. Tap to copy.`}
              >
                <Text style={styles.idLabel}>Dhara ID</Text>
                <Text style={styles.idValue} selectable>{user.dhara_id}</Text>
                <Ionicons name={idCopied ? 'checkmark' : 'copy-outline'} size={13} color={idCopied ? '#7FE0B0' : c.gold} />
                {idCopied && <Text style={styles.idCopied}>Copied</Text>}
              </Pressable>
            ) : null}
            <Text style={styles.email} testID="me-email">{user?.is_guest ? GUEST_EMAIL_TEXT : user?.email || tr('me.guest', lang)}</Text>
            {!!user?.is_guest && <GuestAccountButton gold testID="me-guest-signup" />}
          </View>
          {PRO_UPGRADE_ENABLED && user?.is_pro && <View style={styles.proPill}><Ionicons name="star" size={13} color={c.navy} /><Text style={styles.proTxt}>PRO</Text></View>}
        </View>

        {/* Emergency / SOS — moved here from Home so Home stays calm.
            NOTE: SOSButton renders its own Pressable (opens the helpline
            sheet) — it must be a SIBLING of the "open /emergency" Pressable
            below, never nested inside it, or web renders a <button> inside
            a <button> (invalid HTML) which pops a blocking dev warning. */}
        <View style={styles.emergencyCard} testID="me-emergency-card">
          <Pressable
            style={(s) => [styles.emergencyCardTap, focusRingStyle(s)]}
            onPress={() => router.push('/emergency')}
            accessibilityRole="button"
            accessibilityLabel="Open emergency help — helplines, SOS numbers, what to do next"
          >
            <View style={styles.emergencyIcon}>
              <Ionicons name="alert-circle" size={22} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.emergencyTitle}>Emergency Help</Text>
              <Text style={styles.emergencySub}>Helplines, SOS numbers, what to do next</Text>
            </View>
          </Pressable>
          <SOSButton />
        </View>

        <View style={styles.card}>
          {rows.map((r, i) => (
            <Pressable
              key={r.key}
              style={(s) => [styles.row, i < rows.length - 1 && styles.rowBorder, focusRingStyle(s)]}
              onPress={() => (r.action ? r.action() : r.route && router.push(r.route as any))}
              testID={`me-${r.key}`}
              accessibilityRole="button"
              accessibilityLabel={r.value ? `${r.label ?? tr(r.key, lang)}, ${r.value}` : (r.label ?? tr(r.key, lang))}
            >
              <View style={styles.rowIcon}><Ionicons name={r.icon} size={20} color={c.navy} /></View>
              <Text style={styles.rowLabel}>{r.label ?? tr(r.key, lang)}</Text>
              {r.value && <Text style={styles.rowValue} numberOfLines={1}>{r.value}</Text>}
              <Ionicons name="chevron-forward" size={18} color={c.onSurfaceTertiary} />
            </Pressable>
          ))}
        </View>

        {/* ── What matters to you? — interest picker ─────────────────── */}
        <View style={styles.interestCard} testID="interest-picker">
          <View style={styles.interestHeader}>
            <Ionicons name="sparkles" size={17} color="#F59E0B" />
            <Text style={styles.interestTitle}>Personalize your DHARA</Text>
          </View>
          <Text style={styles.interestSub}>
            Select up to {3} topics — home, suggestions &amp; rights adapt
          </Text>
          <View style={styles.interestGrid}>
            {INTERESTS.map(interest => {
              const isOn = selected.includes(interest.key);
              const canPick = isOn || selected.length < 3;
              return (
                <Pressable
                  key={interest.key}
                  testID={`interest-chip-${interest.key}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${interest.label}${isOn ? ', selected' : ''}`}
                  style={(s) => [
                    styles.interestChip,
                    isOn && { backgroundColor: interest.bgColor, borderColor: interest.color },
                    !canPick && { opacity: 0.38 },
                    focusRingStyle(s),
                  ]}
                  onPress={() => {
                    let next: ProfileInterest[];
                    if (isOn) {
                      next = selected.filter(k => k !== interest.key);
                    } else if (canPick) {
                      next = [...selected, interest.key];
                    } else {
                      setLimitHint(true);
                      return;
                    }
                    setLimitHint(false);
                    setSelected(next);
                    void saveInterests(next);
                  }}
                >
                  <Text style={styles.chipEmoji}>{interest.emoji}</Text>
                  <Text
                    style={[styles.chipLabel, isOn && { color: interest.color }]}
                    numberOfLines={2}
                  >
                    {interest.label}
                  </Text>
                  {isOn && (
                    <View style={[styles.chipCheck, { backgroundColor: interest.color }]}>
                      <Ionicons name="checkmark" size={9} color="#fff" />
                    </View>
                  )}
                </Pressable>
              );
            })}
          </View>
          {limitHint ? (
            <Text testID="interest-limit" style={styles.interestLimit} accessibilityRole="alert" accessibilityLiveRegion="polite">
              You can pick up to 3. Tap one to remove it first.
            </Text>
          ) : selected.length > 0 ? (
            <Text style={styles.interestSaved}>
              ✓ Saved · your home is now personalized
            </Text>
          ) : (
            <Text style={styles.interestHint}>
              No selection · showing general questions
            </Text>
          )}
        </View>

        <Pressable style={(s) => [styles.signout, focusRingStyle(s)]} onPress={signOut} testID="me-signout" accessibilityRole="button" accessibilityLabel={tr('me.signout', lang)}>
          <Ionicons name="log-out-outline" size={20} color={c.error} />
          <Text style={styles.signoutTxt}>{tr('me.signout', lang)}</Text>
        </Pressable>
      </ScrollView>
      <MessageLanguageSheet initial={startingMessageLanguage(language?.code)} visible={inviteAsk} onPick={(code) => { void shareInvite(code); }} onClose={() => setInviteAsk(false)} testID="invite-language" />
      <TourMenu visible={tourOpen} onClose={() => setTourOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: c.background },
  title: { fontFamily: theme.fonts.displayBold, fontSize: 24, color: c.ink, marginBottom: 18 },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: c.navy, borderRadius: 18, padding: 18 },
  avatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: c.gold, alignItems: 'center', justifyContent: 'center' },
  avatarImg: { width: 56, height: 56, borderRadius: 28, borderWidth: 2, borderColor: c.gold },
  avatarTxt: { fontFamily: theme.fonts.displayBold, fontSize: 22, color: c.navy },
  name: { fontFamily: theme.fonts.displayBold, fontSize: 17, color: '#fff' },
  email: { fontFamily: theme.fonts.body, fontSize: 12, color: c.onNavyMuted, marginTop: 2 },
  idPill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, marginTop: 5, marginBottom: 2, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  idLabel: { fontFamily: theme.fonts.body, fontSize: 11, color: c.onNavyMuted },
  idValue: { fontFamily: theme.fonts.bodyBold, fontSize: 12, color: '#fff', letterSpacing: 0.6 },
  idCopied: { fontFamily: theme.fonts.body, fontSize: 11, color: '#7FE0B0' },
  proPill: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: c.gold, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  proTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 12, color: c.navy },
  emergencyCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#FFF0F0', borderRadius: 16, borderWidth: 1, borderColor: c.error, padding: 14, marginTop: 14 },
  emergencyCardTap: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  emergencyIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.error, alignItems: 'center', justifyContent: 'center' },
  emergencyTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: c.ink },
  emergencySub: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, marginTop: 1 },
  card: { backgroundColor: c.surface, borderRadius: 18, borderWidth: 1, borderColor: c.lines, paddingHorizontal: 16, marginTop: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 16 },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: c.divider },
  rowIcon: { width: 40, height: 40, borderRadius: 11, backgroundColor: c.navySoft, alignItems: 'center', justifyContent: 'center' },
  rowLabel: { flex: 1, fontFamily: theme.fonts.bodySemiBold, fontSize: 14, color: c.ink },
  rowValue: { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted, maxWidth: 120 },
  // ── Interest picker ────────────────────────────────────────────────
  interestCard: { backgroundColor: c.surface, borderRadius: 18, borderWidth: 1, borderColor: c.lines, padding: 18, marginTop: 18 },
  interestHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 5 },
  interestTitle: { fontFamily: theme.fonts.displayBold, fontSize: 14, color: c.ink },
  interestSub: { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, marginBottom: 16, lineHeight: 16 },
  interestGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  interestChip: { width: '47%', flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1.5, borderColor: c.lines, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 11, backgroundColor: c.background },
  chipEmoji: { fontSize: 16 },
  chipLabel: { flex: 1, fontFamily: theme.fonts.bodySemiBold, fontSize: 12, color: c.ink, lineHeight: 17 },
  chipCheck: { width: 17, height: 17, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  interestSaved: { fontFamily: theme.fonts.body, fontSize: 12, color: '#087951', marginTop: 14, textAlign: 'center' },
  interestLimit: { fontFamily: theme.fonts.body, fontSize: 13, color: c.error, marginTop: 14, textAlign: 'center' },
  interestHint: { fontFamily: theme.fonts.body, fontSize: 12, color: c.onSurfaceTertiary, marginTop: 14, textAlign: 'center' },
  signout: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: c.lines, paddingVertical: 16, marginTop: 20 },
  signoutTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.error },
});
