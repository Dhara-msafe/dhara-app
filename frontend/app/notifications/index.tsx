/**
 * Notifications (the bell on Home), 21 Dec 2026 — Callistus's ask.
 *
 * Every notification this person was sent, in three sections:
 *   New          not opened yet
 *   Invitations  trusted circle / family invitations waiting for an answer
 *   Completed    opened, or answered
 * Opening a notification moves it to Completed. Approved design:
 * reports/notifications-2026-12-21/notifications-design-v2.png.
 * Server: backend/api/notifications_router.py.
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet, RefreshControl, ActivityIndicator, Alert } from 'react-native';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { ScreenHeader } from '@/src/components/dhara/ScreenHeader';
import { theme } from '@/src/theme';
import { useAuth } from '@/src/auth';
import { useAppLang } from '@/src/lang/store';
import { translate } from '@/src/lang/translate';
import { focusRingStyle } from '@/src/a11yFocus';
import { respondInvitation } from '@/src/trustedCircle/api';
import {
  NotificationItem, NotificationSection, NotificationCounts, EMPTY_COUNTS,
  listNotifications, markNotificationRead, markAllNotificationsRead, emitNotificationsChanged, plainTitle,
} from '@/src/notifications/api';

const c = theme.colors;
const f = theme.fonts;
const HAIRLINE = c.lines;

const SECTIONS: { key: NotificationSection; label: string }[] = [
  { key: 'new', label: 'New' },
  { key: 'invitations', label: 'Invitations' },
  { key: 'completed', label: 'Completed' },
];

type Tone = { fg: string; bg: string };
const RED: Tone = { fg: c.error, bg: '#FCECEC' };
const AMBER: Tone = { fg: c.darkGold, bg: c.goldMuted };
const GREEN: Tone = { fg: c.success, bg: c.successSoft };
const NAVY: Tone = { fg: c.primaryMid, bg: c.navySoft };

function look(type: string): { icon: keyof typeof Ionicons.glyphMap; tone: Tone } {
  switch (type) {
    case 'help_requested':
    case 'silent_alert': return { icon: 'warning-outline', tone: RED };
    case 'missing_person': return { icon: 'search-outline', tone: RED };
    case 'missing_found': return { icon: 'heart-outline', tone: GREEN };
    case 'missed_checkin': return { icon: 'alarm-outline', tone: RED };
    case 'location_unavailable': return { icon: 'cloud-offline-outline', tone: AMBER };
    case 'not_moving': return { icon: 'pause-circle-outline', tone: AMBER };
    case 'route_deviation': return { icon: 'git-branch-outline', tone: AMBER };
    case 'circle_told': return { icon: 'megaphone-outline', tone: AMBER };
    case 'law_changed': return { icon: 'book-outline', tone: AMBER };
    case 'arrival_confirmed': return { icon: 'home-outline', tone: GREEN };
    case 'journey_completed': return { icon: 'flag-outline', tone: NAVY };
    case 'says_safe':
    case 'location_back':
    case 'silent_alert_clear': return { icon: 'checkmark-circle-outline', tone: GREEN };
    case 'invite_accepted': return { icon: 'people-outline', tone: GREEN };
    case 'invitation':
    case 'family_invite': return { icon: 'people-outline', tone: NAVY };
    case 'journey_started':
    case 'journey_status': return { icon: 'navigate-outline', tone: NAVY };
    case 'sharing_ended': return { icon: 'stop-circle-outline', tone: NAVY };
    case 'checkin': return { icon: 'time-outline', tone: NAVY };
    default: return { icon: 'notifications-outline', tone: NAVY };
  }
}

// ── Time helpers ────────────────────────────────────────────────────────────
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
function clock(d: Date): string {
  let h = d.getHours();
  const m = d.getMinutes();
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${m < 10 ? '0' : ''}${m} ${ap}`;
}
function dayGroup(iso?: string | null): string {
  if (!iso) return 'Earlier';
  const t = new Date(iso);
  const days = Math.round((startOfDay(new Date()) - startOfDay(t)) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return 'Earlier this week';
  return 'Earlier';
}
function shortTime(iso?: string | null): string {
  if (!iso) return '';
  const t = new Date(iso);
  const mins = Math.max(0, Math.round((Date.now() - t.getTime()) / 60000));
  const days = Math.round((startOfDay(new Date()) - startOfDay(t)) / 86400000);
  if (days <= 0) {
    if (mins < 1) return 'now';
    if (mins < 60) return `${mins} min`;
    return clock(t);
  }
  if (days === 1) return clock(t);
  if (days < 7) return t.toLocaleDateString('en-IN', { weekday: 'short' });
  return t.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
const sectionTime = (i: NotificationItem, section: NotificationSection) =>
  section === 'completed' ? (i.sort_at || i.read_at || i.created_at) : i.created_at;

function groupByDay(items: NotificationItem[], section: NotificationSection) {
  const out: { title: string; items: NotificationItem[] }[] = [];
  for (const i of items) {
    const g = dayGroup(sectionTime(i, section));
    const last = out[out.length - 1];
    if (last && last.title === g) last.items.push(i); else out.push({ title: g, items: [i] });
  }
  return out;
}

const DONE_LABEL: Record<string, string> = { opened: 'Opened', accepted: 'Accepted', declined: 'Declined' };

/** What someone gets once they accept, in plain words. */
function invitePromises(i: NotificationItem): string[] {
  if (i.kind === 'family') return ['When they arrive', 'Missed check-ins and help requests'];
  return ['When a trip starts and ends', 'Missed check-ins and help requests', 'Their live location, only during a trip'];
}

export default function NotificationsScreen() {
  const { token } = useAuth();
  const router = useRouter();
  const [section, setSection] = useState<NotificationSection>('new');
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [counts, setCounts] = useState<NotificationCounts>(EMPTY_COUNTS);
  const [loading, setLoading] = useState(true);
  const [busyInvite, setBusyInvite] = useState<string | null>(null);

  // 23 Dec 2026: no answer from the server is not "You're all caught up", and
  // a slow answer for one tab must not land under another.
  const [failed, setFailed] = useState(false);
  const loadSeq = useRef(0);
  const load = useCallback(async (s: NotificationSection = section) => {
    if (!token) return;
    const mine = ++loadSeq.current;
    setLoading(true);
    const r = await listNotifications(token, s);
    if (mine !== loadSeq.current) return;
    if (r) { setItems(r.items); setCounts(r.counts); }
    setFailed(!r);
    setLoading(false);
  }, [token, section]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const groups = useMemo(() => groupByDay(items, section), [items, section]);

  const openNote = async (i: NotificationItem) => {
    if (!token) return;
    if (section === 'new') {
      // Moves to Completed: drop it from this list straight away.
      setItems((xs) => xs.filter((x) => x.id !== i.id));
      setCounts((n) => ({ ...n, new: Math.max(0, n.new - 1), total: Math.max(0, n.total - 1) }));
      await markNotificationRead(token, i.id);
    }
    if (i.action_url) router.push(i.action_url as any);
  };

  const answerInvite = async (i: NotificationItem, action: 'accept' | 'decline') => {
    if (!token || busyInvite) return;
    setBusyInvite(i.id);
    try {
      await respondInvitation(token, i.id, action);
      emitNotificationsChanged();
      await load();
    } catch {
      Alert.alert('Could not send your answer', 'Please check your internet and try again.');
    } finally {
      setBusyInvite(null);
    }
  };

  const markAll = async () => {
    if (!token) return;
    setItems([]);
    setCounts((n) => ({ ...n, new: 0, total: n.invitations }));
    await markAllNotificationsRead(token);
  };

  const countFor = (k: NotificationSection) => (k === 'new' ? counts.new : k === 'invitations' ? counts.invitations : 0);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }} edges={['bottom']}>
      <ScreenHeader title="Notifications" subtitle="Alerts, invitations and updates sent to you" />

      <View style={styles.seg} accessibilityRole="tablist">
        {SECTIONS.map(({ key, label }) => {
          const on = section === key;
          const n = countFor(key);
          return (
            <Pressable
              key={key}
              onPress={() => { if (!on) { setItems([]); setFailed(false); setLoading(true); setSection(key); } }}
              style={(s) => [styles.segBtn, on && styles.segBtnOn, focusRingStyle(s)]}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={n > 0 ? `${label}, ${n}` : label}
              testID={`notifications-tab-${key}`}
            >
              <Text style={[styles.segTxt, on && styles.segTxtOn]}>
                {label}
                {n > 0 ? <Text style={[styles.segCount, on && styles.segCountOn]}>{`  ${n}`}</Text> : null}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => load()} />}
        testID="notifications-list"
      >
        {loading && items.length === 0 ? (
          <ActivityIndicator color={c.navy} style={{ marginTop: 48 }} />
        ) : items.length === 0 && failed ? (
          <View style={styles.empty} testID="notifications-failed">
            <View style={styles.emptyIcon}><Ionicons name="cloud-offline-outline" size={22} color={c.primaryMid} /></View>
            <Text style={styles.emptyT}>Could not load your notifications</Text>
            <Text style={styles.emptyS}>There may be new ones. Check your internet and try again.</Text>
            <Pressable onPress={() => load()} hitSlop={10} style={(s) => [{ marginTop: 14 }, focusRingStyle(s)]} accessibilityRole="button" testID="notifications-retry">
              <Text style={styles.markAll}>Try again</Text>
            </Pressable>
          </View>
        ) : items.length === 0 ? (
          <EmptyState section={section} />
        ) : section === 'invitations' ? (
          <>
            <View style={styles.groupRow}><Text style={styles.groupLbl}>Waiting for your answer</Text></View>
            {items.map((i) => (
              <InviteCard key={i.id} item={i} busy={busyInvite === i.id}
                onAnswer={(a) => answerInvite(i, a)}
                onOpen={() => router.push(`/invite/${i.id}` as any)} />
            ))}
            <Text style={styles.foot}>You can leave a circle at any time from Me › Trusted circle.</Text>
          </>
        ) : (
          <>
            {groups.map((g, gi) => (
              <View key={g.title}>
                <View style={styles.groupRow}>
                  <Text style={styles.groupLbl}>{g.title}</Text>
                  {gi === 0 && section === 'new' && items.length > 0 ? (
                    <Pressable onPress={markAll} hitSlop={8} style={focusRingStyle} accessibilityRole="button" testID="notifications-mark-all">
                      <Text style={styles.markAll}>Mark all read</Text>
                    </Pressable>
                  ) : null}
                </View>
                <View style={styles.group}>
                  {g.items.map((i, idx) => (
                    <NoteRow key={`${i.source}-${i.id}`} item={i} section={section} first={idx === 0}
                      onPress={() => (i.source === 'invite' ? router.push(`/invite/${i.id}` as any) : openNote(i))} />
                  ))}
                </View>
              </View>
            ))}
            {section === 'new' ? <Text style={styles.foot}>Opened notifications move to Completed.</Text> : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function NoteRow({ item, section, first, onPress }: {
  item: NotificationItem; section: NotificationSection; first: boolean; onPress: () => void;
}) {
  const done = section === 'completed';
  const { icon, tone } = look(item.type);
  const title = plainTitle(item.title);
  const lang = useAppLang();
  const say = (line: string) => translate(line, lang);
  const live = !done && !!item.action_url && item.action_url.includes('live=1');
  const sub = done
    ? `${DONE_LABEL[item.done || 'opened'] || 'Opened'}${item.read_at ? ` · ${clock(new Date(item.read_at))}` : ''}`
    : item.message;
  return (
    <Pressable
      onPress={onPress}
      style={(s) => [styles.row, !first && styles.rowDivider, s.pressed && styles.rowPressed, focusRingStyle(s)]}
      accessibilityRole="button"
      accessibilityLabel={`${say(title)}. ${say(item.message)}${done ? '' : `, ${say('unread')}`}`}
      testID={`notification-row-${item.id}`}
    >
      {!done ? <View style={styles.unreadDot} /> : null}
      <View style={[styles.icon, { backgroundColor: tone.bg }, done && { opacity: 0.8 }]}>
        <Ionicons name={icon} size={19} color={tone.fg} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={styles.titleLine}>
          <Text style={[styles.title, done && styles.titleDone]} numberOfLines={2}>{title}</Text>
          <Text style={styles.time}>{shortTime(sectionTime(item, section))}</Text>
        </View>
        {!!sub && <Text style={[styles.msg, done && styles.msgDone]} numberOfLines={done ? 1 : 3}>{sub}</Text>}
        {!done && item.urgent ? (
          <View style={styles.tag}><Text style={styles.tagTxt}>Needs attention</Text></View>
        ) : null}
        {live ? <Text style={styles.go}>View live journey  →</Text> : null}
      </View>
    </Pressable>
  );
}

function InviteCard({ item, busy, onAnswer, onOpen }: {
  item: NotificationItem; busy: boolean; onAnswer: (a: 'accept' | 'decline') => void; onOpen: () => void;
}) {
  const name = item.owner_name || 'Someone';
  const family = item.kind === 'family';
  const sent = new Date(item.created_at);
  const sentLbl = `${dayGroup(item.created_at) === 'Today' ? 'Sent today' : `Sent ${sent.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`} at ${clock(sent)}`;
  return (
    <View style={styles.inv} testID={`notification-invite-${item.id}`}>
      <Pressable onPress={onOpen} style={(s) => [styles.who, focusRingStyle(s)]} accessibilityRole="button" accessibilityLabel={`Invitation from ${name}`}>
        <View style={styles.avatar}><Text style={styles.avatarTxt}>{name.trim().charAt(0).toUpperCase()}</Text></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.whoName} numberOfLines={1}>{name}</Text>
          <Text style={styles.whoSub}>{sentLbl}</Text>
        </View>
      </Pressable>
      <Text style={styles.invTxt}>
        {family
          ? `${name} added you as family, so you hear how their trips go.`
          : `${name} would like you in their Trusted Circle, so you can look out for them when they travel.`}
      </Text>
      <View style={styles.gets}>
        {invitePromises(item).map((p) => (
          <View key={p} style={styles.getsRow}>
            <Ionicons name="checkmark" size={15} color={c.success} />
            <Text style={styles.getsTxt}>{p}</Text>
          </View>
        ))}
      </View>
      <View style={styles.btns}>
        <Pressable disabled={busy} onPress={() => onAnswer('decline')} style={(s) => [styles.btn, styles.btnNo, focusRingStyle(s)]} accessibilityRole="button" testID={`notification-invite-decline-${item.id}`}>
          <Text style={styles.btnNoTxt}>Decline</Text>
        </Pressable>
        <Pressable disabled={busy} onPress={() => onAnswer('accept')} style={(s) => [styles.btn, styles.btnYes, focusRingStyle(s)]} accessibilityRole="button" testID={`notification-invite-accept-${item.id}`}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnYesTxt}>{family ? 'OK' : 'Accept'}</Text>}
        </Pressable>
      </View>
    </View>
  );
}

function EmptyState({ section }: { section: NotificationSection }) {
  const copy = {
    new: { icon: 'notifications-outline', t: "You're all caught up", s: 'New alerts and updates will show here.' },
    invitations: { icon: 'people-outline', t: 'No invitations waiting', s: 'When someone adds you to their circle, you can answer here.' },
    completed: { icon: 'checkmark-done-outline', t: 'Nothing here yet', s: 'Notifications you open or answer move here.' },
  }[section];
  return (
    <View style={styles.empty} testID={`notifications-empty-${section}`}>
      <View style={styles.emptyIcon}><Ionicons name={copy.icon as any} size={22} color={c.primaryMid} /></View>
      <Text style={styles.emptyT}>{copy.t}</Text>
      <Text style={styles.emptyS}>{copy.s}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  seg: { flexDirection: 'row', marginHorizontal: 16, marginTop: 10, backgroundColor: '#F2EBDD', borderRadius: 12, padding: 3 },
  segBtn: { flex: 1, minHeight: 36, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  segBtnOn: { backgroundColor: c.surface, shadowColor: '#102A45', shadowOpacity: 0.12, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segTxt: { fontFamily: f.bodySemiBold, fontSize: 13, color: c.muted },
  segTxtOn: { color: c.ink },
  segCount: { fontFamily: f.bodyMedium, color: '#9AA7B3' },
  segCountOn: { color: c.error },
  body: { paddingBottom: 40 },
  groupRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 20, marginBottom: 8, marginHorizontal: 20 },
  groupLbl: { fontFamily: f.bodySemiBold, fontSize: 12, color: c.darkGold, marginHorizontal: 4, marginTop: 4 },
  markAll: { fontFamily: f.bodySemiBold, fontSize: 13, color: c.primaryMid },
  group: { marginHorizontal: 16, backgroundColor: c.surface, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: HAIRLINE, overflow: 'hidden' },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 14, paddingLeft: 14, paddingRight: 14 },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: HAIRLINE, marginLeft: 0 },
  rowPressed: { backgroundColor: '#FBF7EF' },
  unreadDot: { position: 'absolute', left: 5, top: 31, width: 5, height: 5, borderRadius: 3, backgroundColor: c.primaryMid },
  icon: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  titleLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  title: { flex: 1, fontFamily: f.bodyBold, fontSize: 14, color: c.ink, letterSpacing: -0.1 },
  titleDone: { fontFamily: f.bodyMedium, color: '#33475B' },
  time: { fontFamily: f.body, fontSize: 12, color: '#8C99A5', marginTop: 1 },
  msg: { fontFamily: f.body, fontSize: 13, lineHeight: 18, color: '#4A5D70', marginTop: 2 },
  msgDone: { color: '#8C99A5', fontSize: 12 },
  tag: { alignSelf: 'flex-start', backgroundColor: '#FCECEC', borderRadius: 5, paddingHorizontal: 6, paddingVertical: 2, marginTop: 7 },
  tagTxt: { fontFamily: f.bodySemiBold, fontSize: 11, color: c.error },
  go: { fontFamily: f.bodySemiBold, fontSize: 12.5, color: c.primaryMid, marginTop: 7 },
  foot: { fontFamily: f.body, fontSize: 12, color: '#8C99A5', textAlign: 'center', marginTop: 18, marginHorizontal: 40, lineHeight: 18 },
  inv: { marginHorizontal: 16, marginTop: 8, backgroundColor: c.surface, borderRadius: 18, padding: 18, borderWidth: StyleSheet.hairlineWidth, borderColor: HAIRLINE, shadowColor: '#102A45', shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 2 },
  who: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.navy, alignItems: 'center', justifyContent: 'center' },
  avatarTxt: { fontFamily: f.brand, fontSize: 18, color: c.gold },
  whoName: { fontFamily: f.bodySemiBold, fontSize: 15, color: c.ink },
  whoSub: { fontFamily: f.body, fontSize: 12, color: '#8C99A5', marginTop: 1 },
  invTxt: { fontFamily: f.body, fontSize: 13.5, lineHeight: 20, color: '#33475B', marginTop: 14, marginBottom: 12 },
  gets: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: HAIRLINE, paddingTop: 10 },
  getsRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 3 },
  getsTxt: { fontFamily: f.body, fontSize: 12.5, color: '#4A5D70' },
  btns: { flexDirection: 'row', gap: 10, marginTop: 16 },
  btn: { flex: 1, minHeight: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  btnNo: { backgroundColor: '#F2EBDD' },
  btnNoTxt: { fontFamily: f.bodySemiBold, fontSize: 14, color: '#33475B' },
  btnYes: { backgroundColor: c.navy },
  btnYesTxt: { fontFamily: f.bodySemiBold, fontSize: 14, color: '#fff' },
  empty: { alignItems: 'center', paddingTop: 72, paddingHorizontal: 40 },
  emptyIcon: { width: 52, height: 52, borderRadius: 16, backgroundColor: c.navySoft, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  emptyT: { fontFamily: f.bodySemiBold, fontSize: 15, color: c.ink },
  emptyS: { fontFamily: f.body, fontSize: 13, color: '#8C99A5', textAlign: 'center', marginTop: 4, lineHeight: 19 },
});
