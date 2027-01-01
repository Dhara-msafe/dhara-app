/**
 * "Why" card before the phone asks for a permission (Batch B, owner 20 Dec 2026).
 *
 * Before DHARA triggers the phone's own mic / location / notifications pop-up,
 * one small card in the person's language says why, with [Allow …] [Not now].
 * Allow lets the caller go on and show the phone's pop-up. When the phone
 * will no longer ask ("Don't allow" twice), a calm card explains it and offers
 * "Open phone settings" (on the web: how to allow it from the lock icon).
 *
 *   if (!(await askWithWhy('microphone'))) return;   // then request as before
 *
 * Already allowed = no card at all. Mount <PermissionWhyHost /> once (app/_layout).
 */
import React, { useEffect, useState } from 'react';
import { Linking, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from '@/src/auth';
import { theme } from '@/src/theme';
import { focusRingStyle } from '@/src/a11yFocus';
import { FONT_SCALE_CAP } from '@/src/ui/sizeClass';
import { guideExtra } from '@/src/guide/guideExtra';
import { guideLang } from '@/src/guide/guideStrings';
import { useGuideBlocker } from '@/src/guide/guideRegistry';

const c = theme.colors;

export type WhyKind = 'microphone' | 'location' | 'notifications';
type State = 'granted' | 'ask' | 'blocked';
type Card = { kind: WhyKind; mode: 'why' | 'blocked' | 'share' | 'shareWhy'; resolve: (ok: boolean) => void };

let current: Card | null = null;
const listeners = new Set<(c: Card | null) => void>();
const emit = () => listeners.forEach((l) => l(current));

/** Web: once the person said Allow on our card, the browser's own prompt takes over next time. */
const WEB_SAID_YES = (k: WhyKind) => `dhara.permwhy.v1.${k}`;

async function webState(kind: WhyKind): Promise<State> {
  try {
    if (kind === 'notifications') {
      const N = (globalThis as any).Notification;
      if (!N) return 'granted'; // nothing to ask: let the caller carry on
      return N.permission === 'granted' ? 'granted' : N.permission === 'denied' ? 'blocked' : 'ask';
    }
    const name = kind === 'microphone' ? 'microphone' : 'geolocation';
    const st = await (globalThis as any).navigator?.permissions?.query?.({ name });
    if (st?.state === 'granted') return 'granted';
    if (st?.state === 'denied') return 'blocked';
  } catch { /* Safari: state unknown */ }
  return (await AsyncStorage.getItem(WEB_SAID_YES(kind)).catch(() => null)) ? 'granted' : 'ask';
}

async function nativeState(kind: WhyKind): Promise<State> {
  try {
    let res: { granted?: boolean; status?: string; canAskAgain?: boolean } | null = null;
    if (kind === 'microphone') res = await (await import('expo-audio')).AudioModule.getRecordingPermissionsAsync();
    else if (kind === 'location') res = await (await import('expo-location')).getForegroundPermissionsAsync();
    else res = await (await import('expo-notifications')).getPermissionsAsync();
    if (!res) return 'granted';
    if (res.granted || res.status === 'granted') return 'granted';
    return res.canAskAgain === false ? 'blocked' : 'ask';
  } catch { return 'granted'; } // can't tell: never get in the way
}

export async function permissionState(kind: WhyKind): Promise<State> {
  return Platform.OS === 'web' ? webState(kind) : nativeState(kind);
}

/**
 * true = go on (already allowed, or the person tapped Allow: now show the
 * phone's own pop-up). false = stop (Not now, or turned off in settings and
 * `blockedCard` explained it).
 */
export async function askWithWhy(kind: WhyKind, opts: { blockedCard?: boolean } = {}): Promise<boolean> {
  const st = await permissionState(kind);
  if (st === 'granted') return true;
  if (st === 'blocked') {
    if (opts.blockedCard === false) return true; // the caller has its own "turned off" screen
    await show(kind, 'blocked');
    return false;
  }
  const ok = await show(kind, 'why');
  if (ok && Platform.OS === 'web') AsyncStorage.setItem(WEB_SAID_YES(kind), '1').catch(() => {});
  return ok;
}

/**
 * Head Out, every time it opens: says the live location is shared on this
 * trip, with OK and Cancel. Cancel (or the cross) explains why it is needed,
 * with OK again; leaving that one keeps location off. It asks the phone for
 * nothing: permissions belong to the first set-up screen.
 */
export async function confirmShareLocation(): Promise<boolean> {
  // Turned off in the phone's settings: the page itself explains that.
  if ((await permissionState('location')) === 'blocked') return true;
  const ok = (await show('location', 'share')) || (await show('location', 'shareWhy'));
  if (ok && Platform.OS === 'web') AsyncStorage.setItem(WEB_SAID_YES('location'), '1').catch(() => {});
  return ok;
}

function show(kind: WhyKind, mode: Card['mode']): Promise<boolean> {
  return new Promise((resolve) => {
    current?.resolve(false); // only one card at a time
    current = { kind, mode, resolve };
    emit();
  });
}
function close(ok: boolean) {
  const card = current;
  current = null;
  emit();
  card?.resolve(ok);
}

const ICON: Record<WhyKind, any> = { microphone: 'mic', location: 'location', notifications: 'notifications' };

export function PermissionWhyHost() {
  const [card, setCard] = useState<Card | null>(current);
  useEffect(() => { listeners.add(setCard); return () => { listeners.delete(setCard); }; }, []);
  useGuideBlocker('perm-why', !!card);
  const { language } = useAuth();
  const X = guideExtra(language?.code);
  const rtl = guideLang(language?.code).rtl;
  if (!card) return null;

  const dir = rtl ? ({ textAlign: 'right', writingDirection: 'rtl' } as const) : null;
  const why = {
    microphone: { title: X.micTitle, body: X.micBody, allow: X.micAllow },
    location: { title: X.locTitle, body: X.locBody, allow: X.locAllow },
    notifications: { title: X.notifTitle, body: X.notifBody, allow: X.notifAllow },
  }[card.kind];
  const off = {
    microphone: { title: X.micOff, body: X.micOffBody },
    location: { title: X.locTitle, body: X.locBody },
    notifications: { title: X.notifOff, body: X.notifOffBody },
  }[card.kind];
  const blocked = card.mode === 'blocked';
  const share = card.mode === 'share', shareWhy = card.mode === 'shareWhy';
  const title = blocked ? off.title : share ? 'Your live location is shared on this trip'
    : shareWhy ? 'Why is location needed?' : why.title;
  const body = blocked ? off.body
    : shareWhy ? 'So your circle can see where you are and reach you if you need help. DHARA shares it only during this trip. Without it, they will not know where you are.'
    : why.body;
  const no = blocked ? X.close : share ? 'Cancel' : shareWhy ? 'Continue without location' : X.notNow;
  const yes = blocked ? X.openSettings : share || shareWhy ? 'OK' : why.allow;

  return (
    <Modal transparent visible animationType="fade" statusBarTranslucent onRequestClose={() => close(false)}>
      <View style={st.backdrop}>
        <View style={st.card} testID={share || shareWhy ? `headout-${card.mode}` : `perm-why-${card.kind}`} accessibilityViewIsModal>
          <View style={[st.head, rtl && { flexDirection: 'row-reverse' }]}>
            <View style={[st.icon, blocked && { backgroundColor: '#FDECEC' }]}>
              <Ionicons name={blocked ? (`${ICON[card.kind]}-off-outline` as any) : (`${ICON[card.kind]}-outline` as any)} size={22} color={blocked ? '#B42318' : c.darkGold} />
            </View>
            <Pressable
              onPress={() => close(false)}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={X.close}
              testID="perm-why-close"
              style={(s) => [st.cross, focusRingStyle(s)]}
            >
              <Ionicons name="close" size={24} color={c.navy} />
            </Pressable>
          </View>
          <Text style={[st.title, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body} accessibilityRole="header">{title}</Text>
          <Text style={[st.body, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>{body}</Text>
          {blocked && Platform.OS === 'web' && <Text style={[st.hint, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>{X.webBlocked}</Text>}
          <View style={[st.btns, rtl && { flexDirection: 'row-reverse' }]}>
            <Pressable onPress={() => close(false)} accessibilityRole="button" testID="perm-why-later" style={[st.btn, st.ghost]}>
              <Text style={st.ghostText} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{no}</Text>
            </Pressable>
            {!(blocked && Platform.OS === 'web') && (
              <Pressable
                onPress={() => {
                  if (blocked) { void Linking.openSettings().catch(() => {}); close(false); } else close(true);
                }}
                accessibilityRole="button"
                testID="perm-why-allow"
                style={[st.btn, st.main]}
              >
                <Text style={st.mainText} maxFontSizeMultiplier={FONT_SCALE_CAP.chrome}>{yes}</Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(4, 18, 36, 0.55)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  card: {
    width: '100%', maxWidth: 380, backgroundColor: '#FFFFFF', borderRadius: 20, padding: 20,
    borderTopWidth: 4, borderTopColor: c.gold,
    ...Platform.select({
      web: { boxShadow: '0 14px 40px rgba(0,0,0,0.3)' } as any,
      default: { shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 14 },
    }),
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  icon: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#FFF4D6', alignItems: 'center', justifyContent: 'center' },
  cross: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '800', color: c.navy, marginBottom: 6 },
  body: { fontSize: 15, lineHeight: 22, color: '#33475B' },
  hint: { fontSize: 13.5, lineHeight: 20, color: '#5C6B7A', marginTop: 10 },
  btns: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 10, marginTop: 18 },
  btn: { minHeight: 44, borderRadius: 22, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  ghost: { borderWidth: 1.5, borderColor: c.navy },
  ghostText: { fontSize: 14.5, fontWeight: '700', color: c.navy },
  main: { backgroundColor: c.navy },
  mainText: { fontSize: 14.5, fontWeight: '800', color: '#FFFFFF' },
});
