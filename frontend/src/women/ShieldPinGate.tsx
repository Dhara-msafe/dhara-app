/**
 * ShieldPinGate — the Women's Shield PIN screens (16 Dec 2026).
 *
 * Mounted once in app/_layout.tsx. 17 Dec 2026 (Callistus): the PIN page
 * covers a Shield screen (isShieldPinRoute) only (a) the first time, to set
 * the PIN, and (b) while Discreet mode (Hide) is on, to come back out of it,
 * once. The right PIN turns Discreet mode off; after that no Shield screen
 * asks again until Hide is tapped again (shieldNeedsPin). The covered
 * screen's content never shows first: the cover is drawn in the same render
 * as the route change.
 *
 * The pages only say "DHARA" (never "Women's Shield") and keep SOS 112.
 * Steps: set (twice) · enter · Your PIN (change / reset) · current PIN ·
 * send code · enter code · new PIN (twice).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppHeader } from '@/src/ui/kit';
import { theme } from '@/src/theme';
import { useAuth } from '@/src/auth';
import { focusRingStyle } from '@/src/a11yFocus';
import { useGuideBlocker } from '@/src/guide/guideRegistry';
import {
  isShieldPinRoute, unlockShield,
  onShieldLockChange, takeManageRequest, pinApi, rememberPinLocally, checkPinLocally,
  hasLocalPin, markPinKnown, isPinKnown, shieldNeedsPin, type PinError, type PinStatus,
} from './shieldPin';
import { isShieldHiddenOnHome, loadShieldHidden, onShieldHiddenChange, setShieldHiddenOnHome } from './discreetHome';

const c = theme.colors;
const PIN_LEN = 4;
const CODE_LEN = 6;

type Step =
  | 'loading' | 'set1' | 'set2' | 'enter' | 'manage' | 'cur' | 'new1' | 'new2'
  | 'send' | 'code' | 'rnew1' | 'rnew2';

export function ShieldPinGate() {
  const pathname = usePathname();
  const { user, token } = useAuth();
  const uid = user?.id && !user?.is_guest ? user.id : null;
  const [, force] = useState(0);
  const [manage, setManage] = useState(false);

  useEffect(() => onShieldLockChange(() => {
    if (takeManageRequest()) setManage(true);
    force((n) => n + 1);
  }), []);

  // Read this account's saved Discreet mode and whether this phone already
  // knows its PIN (so a PIN set earlier is never asked for again).
  useEffect(() => {
    loadShieldHidden(uid).then(() => force((n) => n + 1));
    if (uid) hasLocalPin(uid).then((has) => { if (has) { markPinKnown(uid); force((n) => n + 1); } });
  }, [uid]);
  useEffect(() => onShieldHiddenChange(() => force((n) => n + 1)), []);

  const onShield = isShieldPinRoute(pathname);
  useEffect(() => { if (!onShield) setManage(false); }, [onShield]);

  // Screen guide waits while the PIN is on screen (owner, 20 Dec 2026).
  const pinOnScreen = !!uid && !!token && (manage || shieldNeedsPin({ onShieldScreen: onShield, discreetOn: isShieldHiddenOnHome(), pinKnown: isPinKnown(uid) }));
  useGuideBlocker('shield-pin', pinOnScreen);

  if (!uid || !token) return null;                     // guests: no account to reset a PIN with
  const discreetOn = isShieldHiddenOnHome();
  const locked = shieldNeedsPin({ onShieldScreen: onShield, discreetOn, pinKnown: isPinKnown(uid) });
  if (!locked && !manage) return null;
  const mode: FlowMode = manage && !locked ? 'manage' : discreetOn ? 'discreet' : 'setup';
  return (
    <PinFlow
      key={`${mode}-${uid}`}
      uid={uid}
      token={token}
      name={user?.name || ''}
      mode={mode}
      onDone={() => {
        markPinKnown(uid);
        unlockShield(uid);
        setShieldHiddenOnHome(false);   // the right PIN ends Discreet mode
        setManage(false);
      }}
      onCloseManage={() => setManage(false)}
    />
  );
}

/** setup = first time (set a PIN, or pass straight through if one exists);
 *  discreet = coming back out of Discreet mode; manage = Change / Reset. */
type FlowMode = 'setup' | 'discreet' | 'manage';

function PinFlow({ uid, token, mode, onDone, onCloseManage }: {
  uid: string; token: string; name: string; mode: FlowMode;
  onDone: () => void; onCloseManage: () => void;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const startManage = mode === 'manage';
  const [step, setStep] = useState<Step>(startManage ? 'manage' : 'loading');
  const [status, setStatus] = useState<PinStatus | null>(null);
  const [digits, setDigits] = useState('');
  const [first, setFirst] = useState('');
  const [current, setCurrent] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [againIn, setAgainIn] = useState(0);
  // 18 Dec 2026 (Callistus): Change PIN also goes by a 6-digit code (no current PIN).
  const [why, setWhy] = useState<'change' | 'forgot'>('forgot');
  const offline = useRef(false);

  // First look: has she set a PIN?
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    let alive = true;
    pinApi.status(token).then((st) => {
      if (!alive) return;
      setStatus(st);
      if (st.has_pin) markPinKnown(uid);
      // A PIN set earlier is only asked for to leave Discreet mode.
      if (mode === 'setup' && st.has_pin) { done.current(); return; }
      if (!startManage) setStep(st.has_pin ? 'enter' : 'set1');
      if (st.wait_seconds) setMsg(`Too many tries. Wait ${st.wait_seconds} seconds.`);
    }).catch(async () => {
      if (!alive || startManage) return;
      // No network: use the PIN remembered on this phone; with none, let her
      // in, so her safety tools still work offline.
      offline.current = true;
      if (await hasLocalPin(uid)) setStep('enter'); else done.current();
    });
    return () => { alive = false; };
    // onDone is new on every render of the gate; asking again then put the
    // person back on the first step while typing the PIN.
  }, [token, uid, startManage, mode]);

  // "Send again" countdown.
  useEffect(() => {
    if (againIn <= 0) return;
    const t = setTimeout(() => setAgainIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [againIn]);

  const go = (s: Step, keepMsg = false) => { setDigits(''); if (!keepMsg) setMsg(''); setStep(s); };
  const leave = () => router.replace('/(tabs)/home');

  const back = () => {
    switch (step) {
      case 'set2': return go('set1');
      case 'cur': case 'send': return startManage ? go('manage') : go('enter');
      case 'new1': return go('cur');
      case 'new2': return go('new1');
      case 'code': return go('send');
      case 'rnew1': case 'rnew2': return go('send');
      case 'manage': return onCloseManage();
      default: return startManage ? onCloseManage() : leave();
    }
  };

  const fail = (e: unknown) => {
    const err = e as PinError;
    setMsg(err?.message || 'Something went wrong. Please try again.');
  };

  const submit = useCallback(async (value: string) => {
    setBusy(true);
    try {
      if (step === 'set1') { setFirst(value); go('set2'); }
      else if (step === 'set2') {
        if (value !== first) { setFirst(''); go('set1', true); setMsg("PINs don't match. Try again."); }
        else { await pinApi.set(token, value); await rememberPinLocally(uid, value); onDone(); }
      } else if (step === 'enter') {
        try {
          await pinApi.verify(token, value);
          await rememberPinLocally(uid, value);
          onDone();
        } catch (e) {
          const err = e as PinError;
          if (err?.offline) {
            const ok = await checkPinLocally(uid, value);
            if (ok) { onDone(); return; }
            setDigits(''); setMsg(ok === false ? "That PIN isn't right." : err.message); return;
          }
          setDigits('');
          setMsg(err?.code === 'wrong_pin' && err.tries_left
            ? `That PIN isn't right. ${err.tries_left} ${err.tries_left === 1 ? 'try' : 'tries'} left.`
            : err?.message || "That PIN isn't right.");
        }
      } else if (step === 'cur') { setCurrent(value); go('new1'); }
      else if (step === 'new1' || step === 'rnew1') { setFirst(value); go(step === 'new1' ? 'new2' : 'rnew2'); }
      else if (step === 'new2' || step === 'rnew2') {
        if (value !== first) { setFirst(''); go(step === 'new2' ? 'new1' : 'rnew1', true); setMsg("PINs don't match. Try again."); return; }
        if (step === 'new2') {
          try { await pinApi.change(token, current, value); }
          catch (e) { setCurrent(''); go('cur', true); fail(e); return; }
        } else {
          try { await pinApi.resetComplete(token, resetToken, value); }
          catch (e) { go('send', true); fail(e); return; }
        }
        await rememberPinLocally(uid, value);
        onDone();
      } else if (step === 'code') {
        try {
          const r = await pinApi.resetVerify(token, value);
          setResetToken(r.reset_token); go('rnew1');
        } catch (e) { setDigits(''); fail(e); }
      }
    } catch (e) { setDigits(''); fail(e); }
    finally { setBusy(false); }
  }, [step, first, token, uid, current, resetToken, onDone]);

  const sendCode = async () => {
    setBusy(true); setMsg('');
    try { await pinApi.resetRequest(token); setAgainIn(60); go('code'); }
    catch (e) { fail(e); }
    finally { setBusy(false); }
  };

  const press = (k: string) => {
    if (busy) return;
    const max = step === 'code' ? CODE_LEN : PIN_LEN;
    if (k === 'del') { setDigits((d) => d.slice(0, -1)); return; }
    if (digits.length >= max) return;
    const next = digits + k;
    setDigits(next);
    if (msg && step !== 'set1' && step !== 'new1' && step !== 'rnew1') setMsg('');
    if (next.length === max) setTimeout(() => submit(next), 120);
  };

  // Physical keyboard on the web.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('del');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const text: Record<Step, { title: string; sub?: string; icon?: 'lock' | 'ok' }> = {
    loading: { title: '' },
    set1: { title: 'Set a 4-digit PIN', sub: "You'll only need it after you tap Hide (Discreet mode), to bring your safety tools back. If you forget it, we'll send a code to your email and WhatsApp.", icon: 'lock' },
    set2: { title: 'Type the PIN again', sub: "To make sure it's right.", icon: 'lock' },
    enter: { title: 'Enter your PIN', icon: 'lock' },
    manage: { title: 'Your PIN', sub: 'Your PIN is asked only after you tap Hide (Discreet mode), once, to bring your safety tools back. SOS 112 and Emergency never ask for it.' },
    cur: { title: 'Enter your current PIN', sub: "Then you'll choose a new one.", icon: 'lock' },
    new1: { title: 'Choose a new PIN', sub: 'Type it, then type it again.', icon: 'lock' },
    new2: { title: 'Type the new PIN again', sub: "To make sure it's right.", icon: 'lock' },
    send: { title: why === 'change' ? 'Change your PIN' : 'Reset your PIN', sub: "We'll send a 6-digit code to:" },
    code: { title: 'Enter the code', sub: "Sent to your email and WhatsApp. It works for 10 minutes. Check spam if you can't see it." },
    rnew1: { title: 'Code accepted', sub: 'Now choose a new 4-digit PIN. Nothing is deleted.', icon: 'ok' },
    rnew2: { title: 'Type the new PIN again', sub: "To make sure it's right.", icon: 'lock' },
  };
  const t = text[step];
  const showPad = !['loading', 'manage', 'send'].includes(step);
  const isError = /isn't right|don't match|Too many|couldn't|No internet|expired|wrong|again and try/i.test(msg);

  return (
    <View style={styles.overlay} testID="shield-pin-gate">
      <AppHeader onBack={back} backTestID="shield-pin-back" />
      <View style={[styles.body, { paddingBottom: Math.max(insets.bottom, 12) + 12 }]}>
        {step === 'loading' ? null : (
          <>
            {t.icon && (
              <View style={[styles.icon, t.icon === 'ok' && { backgroundColor: '#EDFAF2' }]}>
                <Ionicons name={t.icon === 'ok' ? 'checkmark' : 'lock-closed-outline'} size={26} color={t.icon === 'ok' ? '#1E5E3A' : '#7a5a12'} />
              </View>
            )}
            <Text style={styles.title} accessibilityRole="header" testID="shield-pin-title">{t.title}</Text>
            {!!t.sub && <Text style={styles.sub}>{t.sub}</Text>}

            {step === 'manage' && (
              <View style={{ gap: 10, marginTop: 6 }}>
                <Option testID="shield-pin-change" title="Change PIN" sub="We'll send a 6-digit code to your email and WhatsApp" onPress={() => { setWhy('change'); go('send'); }} />
                <Option testID="shield-pin-reset" title="Forgot PIN? Reset with a code" sub="Code sent to your email and WhatsApp" onPress={() => { setWhy('forgot'); go('send'); }} />
              </View>
            )}

            {step === 'send' && (
              <View style={{ gap: 10 }}>
                {!!status?.email_hint && <Channel icon="mail-outline" label="Email" value={status.email_hint} />}
                {!!status?.whatsapp_hint && <Channel icon="logo-whatsapp" label="WhatsApp" value={status.whatsapp_hint} green />}
                <Text style={styles.small}>Wrong email or number? Change it in Me › Edit profile.</Text>
              </View>
            )}

            {showPad && step !== 'code' && (
              <View style={styles.dots} accessibilityLabel={`${digits.length} of ${PIN_LEN} digits entered`}>
                {Array.from({ length: PIN_LEN }).map((_, i) => (
                  <View key={i} style={[styles.dot, i < digits.length && styles.dotOn]} />
                ))}
              </View>
            )}
            {step === 'code' && (
              <View style={styles.codeRow} accessibilityLabel={`${digits.length} of ${CODE_LEN} digits entered`}>
                {Array.from({ length: CODE_LEN }).map((_, i) => (
                  <View key={i} style={[styles.codeBox, i < digits.length && styles.codeBoxOn, i === digits.length && styles.codeBoxNext]}>
                    <Text style={styles.codeDigit}>{digits[i] || ''}</Text>
                  </View>
                ))}
              </View>
            )}

            {!!msg && <Text style={[styles.msg, isError && styles.msgErr]} testID="shield-pin-msg">{msg}</Text>}

            {(step === 'enter' || step === 'cur') && (
              <Pressable onPress={() => { setWhy('forgot'); go('send'); }} style={(s) => [styles.link, focusRingStyle(s)]} testID="shield-pin-forgot" accessibilityRole="button">
                <Text style={styles.linkTxt}>Forgot PIN?</Text>
              </Pressable>
            )}
            {step === 'code' && (
              againIn > 0
                ? <Text style={styles.again}>Send again in 0:{String(againIn).padStart(2, '0')}</Text>
                : <Pressable onPress={sendCode} style={(s) => [styles.link, focusRingStyle(s)]} testID="shield-pin-resend" accessibilityRole="button"><Text style={styles.linkTxt}>Send again</Text></Pressable>
            )}

            <View style={{ flex: 1 }} />
            {step === 'send' && (
              <Pressable onPress={sendCode} disabled={busy} style={(s) => [styles.btn, busy && { opacity: 0.6 }, focusRingStyle(s)]} testID="shield-pin-send" accessibilityRole="button">
                <Text style={styles.btnTxt}>{busy ? 'Sending…' : 'Send code'}</Text>
              </Pressable>
            )}
            {showPad && <Pad onPress={press} />}
          </>
        )}
      </View>
    </View>
  );
}

function Pad({ onPress }: { onPress: (k: string) => void }) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];
  return (
    <View style={styles.pad} testID="shield-pin-pad">
      {keys.map((k, i) => k === '' ? <View key={i} style={styles.keyBlank} /> : (
        <Pressable
          key={i}
          onPress={() => onPress(k)}
          style={(s) => [k === 'del' ? styles.keyBlank : styles.key, s.pressed && { opacity: 0.6 }, focusRingStyle(s)]}
          testID={`shield-pin-key-${k}`}
          accessibilityRole="button"
          accessibilityLabel={k === 'del' ? 'Delete' : k}
        >
          {k === 'del'
            ? <Ionicons name="backspace-outline" size={26} color={c.navy} />
            : <Text style={styles.keyTxt}>{k}</Text>}
        </Pressable>
      ))}
    </View>
  );
}

function Option({ title, sub, onPress, testID }: { title: string; sub: string; onPress: () => void; testID: string }) {
  return (
    <Pressable onPress={onPress} style={(s) => [styles.option, focusRingStyle(s)]} testID={testID} accessibilityRole="button">
      <View style={{ flex: 1 }}>
        <Text style={styles.optTitle}>{title}</Text>
        <Text style={styles.optSub}>{sub}</Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={c.muted} />
    </Pressable>
  );
}

function Channel({ icon, label, value, green }: { icon: any; label: string; value: string; green?: boolean }) {
  return (
    <View style={styles.option}>
      <Ionicons name={icon} size={22} color={green ? '#1E9E5A' : c.navy} />
      <View style={{ flex: 1 }}>
        <Text style={styles.optTitle}>{label}</Text>
        <Text style={styles.optSub}>{value}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 9990, elevation: 48, backgroundColor: c.cream },
  body: { flex: 1, paddingHorizontal: 24, paddingTop: 22, width: '100%', maxWidth: 480, alignSelf: 'center' },
  icon: { width: 58, height: 58, borderRadius: 18, backgroundColor: '#FFF1D6', alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  title: { fontFamily: theme.fonts.displayBold, fontSize: 24, color: c.ink, marginBottom: 6 },
  sub: { fontFamily: theme.fonts.body, fontSize: 15, lineHeight: 22, color: c.muted, marginBottom: 18 },
  small: { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted, marginTop: 2 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 20, marginTop: 8, marginBottom: 8 },
  dot: { width: 18, height: 18, borderRadius: 9, borderWidth: 2.5, borderColor: c.navy },
  dotOn: { backgroundColor: c.navy },
  codeRow: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 4, marginBottom: 8 },
  codeBox: { width: 46, height: 58, borderRadius: 13, borderWidth: 1.5, borderColor: '#D6CDB8', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  codeBoxOn: { borderColor: c.navy },
  codeBoxNext: { borderColor: c.gold, borderWidth: 2 },
  codeDigit: { fontFamily: theme.fonts.displayBold, fontSize: 24, color: c.navy },
  msg: { fontFamily: theme.fonts.bodySemiBold, fontSize: 14, color: c.muted, textAlign: 'center', marginTop: 6 },
  msgErr: { color: '#B3261E' },
  link: { alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 12, marginTop: 4 },
  linkTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: c.blue },
  again: { fontFamily: theme.fonts.bodySemiBold, fontSize: 14, color: '#8A96A3', textAlign: 'center', marginTop: 10 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: '#ECE3D1', borderRadius: 16, paddingVertical: 14, paddingHorizontal: 16 },
  optTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: c.ink },
  optSub: { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted, marginTop: 2 },
  btn: { backgroundColor: c.navy, borderRadius: 16, minHeight: 54, alignItems: 'center', justifyContent: 'center' },
  btnTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 16, color: '#fff' },
  pad: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  key: { width: '31.5%', height: 60, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: '#ECE3D1', alignItems: 'center', justifyContent: 'center' },
  keyBlank: { width: '31.5%', height: 60, alignItems: 'center', justifyContent: 'center' },
  keyTxt: { fontFamily: theme.fonts.displayBold, fontSize: 24, color: c.navy },
});
