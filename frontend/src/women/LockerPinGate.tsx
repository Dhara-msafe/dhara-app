/**
 * LockerPin — Evidence locker PIN screens (16 Dec 2026).
 *
 * Same number pad and dots as the Women's Shield PIN, in the app's usual
 * cream and navy. The PIN stays on this phone (src/women/evidenceLock.ts);
 * the server only sends a code when she forgets it.
 *
 *   gate   : first time  -> choose (6-digit / 4-digit / Women's Shield PIN)
 *                         -> type -> type again -> "Your locker is locked"
 *            next times  -> enter (wrong PIN: tries left, then a wait)
 *   manage : "Your locker PIN" -> change / use Shield PIN / forgot
 *   forgot : send code (email + WhatsApp) -> 6-digit code -> choose again
 *
 * "Use my Women's Shield PIN" checks those 4 digits with the server once,
 * then keeps a salted copy here like any locker PIN, so the locker still
 * opens offline. If she later changes her Shield PIN, a "wrong" locker PIN
 * is checked with the server once more and the copy follows. The choice is
 * only offered when the Women's Shield PIN exists on the server.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppHeader } from '@/src/ui/kit';
import { theme } from '@/src/theme';
import { useAuth } from '@/src/auth';
import { API_BASE } from '@/src/apiBase';
import { focusRingStyle } from '@/src/a11yFocus';
import {
  hasPin, setPin, verifyPin, getPinInfo, getLockoutRemainingMs, type PinMode,
} from './evidenceLock';

const c = theme.colors;
const CODE_LEN = 6;

type Kind = 'six' | 'four' | 'shield';
type Step =
  | 'loading' | 'choose' | 'set1' | 'set2' | 'shield' | 'done'
  | 'enter' | 'manage' | 'cur' | 'send' | 'code';

type ApiErr = { status: number; code?: string; message: string; wait_seconds?: number; tries_left?: number };

async function api<T>(token: string | null, path: string, method: 'GET' | 'POST', body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${API_BASE}/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw { status: 0, message: 'No internet. Check your connection and try again.' } as ApiErr;
  }
  let data: any = null;
  try { data = await r.json(); } catch { /* empty */ }
  if (!r.ok) {
    const d = data?.detail;
    throw (typeof d === 'object' && d
      ? { status: r.status, code: d.code, message: d.message || 'Something went wrong.', wait_seconds: d.wait_seconds, tries_left: d.tries_left }
      : { status: r.status, message: typeof d === 'string' ? d : 'Something went wrong. Please try again.' }) as ApiErr;
  }
  return data as T;
}

function waitText(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return s < 60 ? `${s} seconds` : `${Math.ceil(s / 60)} min`;
}

export function LockerPin({ mode, onUnlock, onClose }: {
  mode: 'gate' | 'manage';
  /** gate: PIN right (or new PIN saved). */
  onUnlock?: () => void;
  /** manage: closed or finished. */
  onClose?: () => void;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { token } = useAuth();
  const [step, setStep] = useState<Step>('loading');
  const [kind, setKind] = useState<Kind>('six');
  const [pinLen, setPinLen] = useState<number | null>(6);   // null = older 4-6 digit PIN
  const [pinMode, setPinMode] = useState<PinMode>('own');
  const [shieldReady, setShieldReady] = useState(false);
  const [digits, setDigits] = useState('');
  const [first, setFirst] = useState('');
  const [msg, setMsg] = useState('');
  const [waitMs, setWaitMs] = useState(0);
  const [busy, setBusy] = useState(false);
  const [hints, setHints] = useState<{ email_hint?: string; whatsapp_hint?: string }>({});
  const [againIn, setAgainIn] = useState(0);
  // 18 Dec 2026 (Callistus): Change PIN goes by a 6-digit code too.
  const [why, setWhy] = useState<'change' | 'forgot'>('forgot');
  const [afterChoose, setAfterChoose] = useState<'gate' | 'manage'>(mode);
  const busyRef = useRef(false);
  const shieldFromManage = useRef(false);

  // Is the Women's Shield PIN set up on the server? (Only then is it offered.)
  useEffect(() => {
    if (!token) return;
    api<{ has_pin: boolean }>(token, '/shield-pin/status', 'GET')
      .then((s) => setShieldReady(!!s?.has_pin)).catch(() => setShieldReady(false));
  }, [token]);

  useEffect(() => {
    (async () => {
      const info = await getPinInfo();
      setPinLen(info.len); setPinMode(info.mode);
      if (mode === 'manage') { setStep('manage'); return; }
      const exists = await hasPin().catch(() => false);
      if (exists) { setWaitMs(await getLockoutRemainingMs()); setStep('enter'); }
      else setStep('choose');
    })();
  }, [mode]);

  useEffect(() => {
    if (waitMs <= 0) return;
    const id = setInterval(() => setWaitMs((ms) => Math.max(0, ms - 1000)), 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waitMs > 0]);

  useEffect(() => {
    if (againIn <= 0) return;
    const id = setTimeout(() => setAgainIn((n) => n - 1), 1000);
    return () => clearTimeout(id);
  }, [againIn]);

  const go = (s: Step, m = '') => { setDigits(''); setMsg(m); setStep(s); };

  const lenFor = (s: Step): number | null => {
    if (s === 'code') return CODE_LEN;
    if (s === 'shield') return 4;
    if (s === 'set1' || s === 'set2') return kind === 'four' ? 4 : 6;
    if (s === 'enter' || s === 'cur') return pinLen;   // null: 4-6, needs Unlock
    return null;
  };
  const want = lenFor(step);
  const maxLen = want ?? 6;

  const finishNewPin = async (pin: string, m: PinMode) => {
    await setPin(pin, m);
    setPinLen(pin.length); setPinMode(m);
    go('done');
  };

  const sendCode = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setMsg('');
    try {
      const out = await api<{ email_hint: string; whatsapp_hint: string }>(token, '/locker-pin/reset/request', 'POST');
      setHints(out); setAgainIn(60); go('code');
    } catch (e: any) {
      setMsg(e?.message || "We couldn't send the code.");
    } finally { busyRef.current = false; setBusy(false); }
  }, [token]);

  const submit = useCallback(async (value: string) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try {
      if (step === 'set1') { setFirst(value); go('set2'); return; }
      if (step === 'set2') {
        if (value !== first) { setFirst(''); go('set1', "The PINs don't match. Try again."); return; }
        await finishNewPin(value, 'own'); return;
      }
      if (step === 'shield') {
        try {
          await api(token, '/shield-pin/verify', 'POST', { pin: value });
          await finishNewPin(value, 'shield');
        } catch (e: any) {
          setDigits('');
          setMsg(e?.code === 'wrong_pin'
            ? `That isn't your Women's Shield PIN. ${e.tries_left ?? ''} tries left.`.replace(' . ', '. ')
            : e?.message || 'Could not check that PIN.');
        }
        return;
      }
      if (step === 'code') {
        try {
          await api(token, '/locker-pin/reset/verify', 'POST', { code: value });
          setAfterChoose('gate');
          go('choose', why === 'change' ? 'Code accepted. Choose your new locker PIN, or use your Women\'s Shield PIN. Nothing in your locker is deleted.' : 'Code accepted. Choose a new locker PIN. Nothing in your locker is deleted.');
        } catch (e: any) { setDigits(''); setMsg(e?.message || "That code isn't right."); }
        return;
      }
      if (step === 'enter' || step === 'cur') {
        const fresh = await getLockoutRemainingMs();
        if (fresh > 0) { setWaitMs(fresh); setDigits(''); return; }
        let res = await verifyPin(value);
        if (!res.ok && pinMode === 'shield' && value.length === 4 && token) {
          // Her Shield PIN may have changed since: ask the server once.
          try { await api(token, '/shield-pin/verify', 'POST', { pin: value }); await setPin(value, 'shield'); res = { ok: true }; }
          catch { /* keep the local answer */ }
        }
        setDigits('');
        if (res.ok) {
          if (pinLen === null) { await setPin(value, pinMode); setPinLen(value.length); }
          if (step === 'enter') { onUnlock?.(); return; }
          setAfterChoose('manage'); go('choose'); return;
        }
        if (res.reason === 'locked_out') { setWaitMs(res.retryAfterMs); setMsg(`Too many tries. Wait ${waitText(res.retryAfterMs)}.`); }
        else setMsg(`That PIN isn't right. ${res.attemptsRemaining} ${res.attemptsRemaining === 1 ? 'try' : 'tries'} left.`);
      }
    } finally { busyRef.current = false; setBusy(false); }
  }, [step, first, kind, pinMode, pinLen, token, onUnlock]);

  const press = useCallback((k: string) => {
    if (busyRef.current || waitMs > 0) return;
    setMsg((m) => (/match|accepted/i.test(m) ? m : ''));
    setDigits((d) => {
      if (k === 'del') return d.slice(0, -1);
      if (d.length >= maxLen) return d;
      const next = d + k;
      if (want && next.length === want) setTimeout(() => submit(next), 120);
      return next;
    });
  }, [maxLen, want, submit, waitMs]);

  // Typing on a computer keyboard works too (web).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('del');
      else if (e.key === 'Enter' && want === null && digits.length >= 4) submit(digits);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [press, submit, want, digits]);

  const back = () => {
    if (mode === 'manage' && (step === 'manage' || step === 'done')) { onClose?.(); return; }
    if (step === 'shield' && shieldFromManage.current) { shieldFromManage.current = false; go('manage'); return; }
    if (step === 'set1' || step === 'set2' || step === 'shield') { go('choose'); return; }
    if (step === 'send' || step === 'code') { go(mode === 'manage' ? 'manage' : 'enter'); return; }
    if (step === 'cur' || step === 'choose') {
      if (mode === 'manage') { go('manage'); return; }
      if (step === 'choose' && afterChoose === 'gate' && msg.startsWith('Code accepted')) { go('enter'); return; }
    }
    router.canGoBack() ? router.back() : router.replace('/(tabs)/home');
  };

  const kindLabel = kind === 'four' ? '4-digit' : '6-digit';
  const T: Record<Step, { title: string; sub?: string; icon?: 'lock' | 'ok' | 'shield' }> = {
    loading: { title: '' },
    choose: { title: 'Lock your evidence', sub: 'Choose a PIN. Only you can open your recordings and photos.', icon: 'lock' },
    set1: { title: `Set a ${kindLabel} PIN`, sub: kind === 'four' ? "Don't use your birthday or 1234." : "Don't use your birthday or 123456.", icon: 'lock' },
    set2: { title: 'Type the PIN again', sub: "To make sure it's right.", icon: 'lock' },
    shield: { title: "Type your Women's Shield PIN", sub: 'The locker will open with the same 4 digits. If you change your Shield PIN later, the locker follows.', icon: 'shield' },
    done: { title: 'Your locker is locked', sub: "You'll enter this PIN each time you open it. Forgot it? Reset it with a code sent to your email and WhatsApp.", icon: 'ok' },
    enter: { title: 'Enter your locker PIN', sub: 'Your evidence stays locked until then.', icon: 'lock' },
    manage: { title: 'Your locker PIN', sub: 'Asked every time you open the locker.' },
    cur: { title: 'Enter your current PIN', sub: 'Then choose the new one.', icon: 'lock' },
    send: { title: why === 'change' ? 'Change your locker PIN' : 'Reset your locker PIN', sub: "We'll send a 6-digit code to the email and WhatsApp on your account." },
    code: { title: 'Enter the code', sub: "Sent to your email and WhatsApp. It works for 10 minutes. Check spam if you can't see it." },
  };
  const t = T[step];
  const showPad = ['set1', 'set2', 'shield', 'enter', 'cur', 'code'].includes(step);
  const isError = /isn't|don't|Too many|couldn't|No internet|expired|wrong|Could not/i.test(msg);
  const dotCount = want ?? Math.max(4, digits.length);

  return (
    <View style={styles.root} testID="evidence-pin-gate">
      <AppHeader onBack={back} backTestID="evidence-pin-back" />
      <View style={[styles.body, { paddingBottom: Math.max(insets.bottom, 12) + 12 }]}>
        {step === 'loading' ? <ActivityIndicator color={c.navy} style={{ marginTop: 60 }} /> : (
          <>
            {t.icon && (
              <View style={[styles.badge, t.icon === 'ok' && styles.badgeOk]}>
                <Ionicons
                  name={t.icon === 'ok' ? 'checkmark' : t.icon === 'shield' ? 'shield-half' : 'lock-closed'}
                  size={t.icon === 'ok' ? 34 : 26}
                  color={t.icon === 'ok' ? '#1d9a57' : c.gold}
                />
              </View>
            )}
            <Text style={[styles.title, step === 'done' && { textAlign: 'center' }]} accessibilityRole="header" testID="evidence-pin-title">{t.title}</Text>
            {!!t.sub && <Text style={[styles.sub, step === 'done' && { textAlign: 'center' }]}>{t.sub}</Text>}

            {step === 'choose' && (
              <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 11 }}>
                {!!msg && <Text style={[styles.msg, { textAlign: 'left', marginTop: 0 }]}>{msg}</Text>}
                <Choice testID="evidence-pin-kind-six" on={kind === 'six'} onPress={() => setKind('six')}
                  title="6-digit PIN" tag="Safest" sub="Hardest for anyone to guess" meter={[3, 'good']} />
                <Choice testID="evidence-pin-kind-four" on={kind === 'four'} onPress={() => setKind('four')}
                  title="4-digit PIN" sub="Quicker to type" meter={[2, 'mid']} />
                <Choice testID="evidence-pin-kind-shield" on={kind === 'shield'} disabled={!shieldReady}
                  onPress={() => setKind('shield')} title="Use my Women's Shield PIN"
                  sub={shieldReady ? 'One PIN for both. Less safe.' : "Set up your Women's Shield PIN first."} meter={[1, 'low']} />
              </ScrollView>
            )}

            {step === 'manage' && (
              <View style={{ gap: 10, marginTop: 4 }}>
                <Option testID="evidence-pin-change" title="Change locker PIN" sub="We'll send a 6-digit code to your email and WhatsApp" onPress={() => { setWhy('change'); go('send'); }} />
                <Option testID="evidence-pin-reset" title="Forgot PIN? Reset with a code" sub="Code sent to your email and WhatsApp" onPress={() => { setWhy('forgot'); go('send'); }} />
                {pinMode === 'shield' ? (
                  <Text style={styles.small} testID="evidence-pin-using-shield">Now using your Women's Shield PIN. To go back to a separate locker PIN, tap Change locker PIN.</Text>
                ) : (
                  <Option testID="evidence-pin-use-shield" title="Use my Women's Shield PIN"
                    sub={shieldReady ? 'One PIN for both. Type your Shield PIN to switch.' : "Set up your Women's Shield PIN first (open Women's Shield)."}
                    onPress={() => { if (shieldReady) { shieldFromManage.current = true; go('shield'); } }} />
                )}
                <Text style={styles.small}>Your saved recordings and photos are kept when you change or reset the PIN.</Text>
              </View>
            )}

            {step === 'send' && (
              <View style={{ gap: 10 }}>
                <Option icon="mail-outline" title="Email" sub={hints.email_hint || 'The email on your account'} />
                <Option icon="logo-whatsapp" green title="WhatsApp" sub={hints.whatsapp_hint || 'The phone number on your account'} />
                <Text style={styles.small}>Wrong email or number? Change it in Me › Edit profile.</Text>
              </View>
            )}

            {showPad && step !== 'code' && (
              <View style={styles.dots} accessibilityLabel={`${digits.length} digits entered`}>
                {Array.from({ length: dotCount }).map((_, i) => (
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

            {!!msg && step !== 'choose' && <Text style={[styles.msg, isError && styles.msgErr]} testID="evidence-pin-error">{msg}</Text>}
            {waitMs > 0 && (step === 'enter' || step === 'cur') && (
              <Text style={[styles.msg, styles.msgErr]} testID="evidence-pin-lockout">Try again in {waitText(waitMs)}.</Text>
            )}

            {(step === 'set1' || step === 'set2') && (
              <Pressable onPress={() => go('choose')} style={(s) => [styles.link, focusRingStyle(s)]} testID="evidence-pin-change-type" accessibilityRole="button">
                <Text style={styles.linkTxt}>Change PIN type</Text>
              </Pressable>
            )}
            {step === 'shield' && (
              <Pressable onPress={() => { setKind('six'); go('set1'); }} style={(s) => [styles.link, focusRingStyle(s)]} accessibilityRole="button">
                <Text style={styles.linkTxt}>Make a separate locker PIN instead</Text>
              </Pressable>
            )}
            {(step === 'enter' || step === 'cur') && (
              <Pressable onPress={() => { setWhy('forgot'); go('send'); }} style={(s) => [styles.link, focusRingStyle(s)]} testID="evidence-pin-forgot" accessibilityRole="button">
                <Text style={styles.linkTxt}>Forgot PIN?</Text>
              </Pressable>
            )}
            {step === 'code' && (
              againIn > 0
                ? <Text style={styles.again}>Send again in 0:{String(againIn).padStart(2, '0')}</Text>
                : <Pressable onPress={sendCode} style={(s) => [styles.link, focusRingStyle(s)]} accessibilityRole="button"><Text style={styles.linkTxt}>Send again</Text></Pressable>
            )}

            <View style={{ flex: 1 }} />
            {step === 'choose' && (
              <Big testID="evidence-pin-continue" label="Continue" onPress={() => go(kind === 'shield' ? 'shield' : 'set1')} />
            )}
            {step === 'done' && (
              <Big testID="evidence-pin-open" label={mode === 'manage' ? 'Done' : 'Open my locker'} onPress={() => (mode === 'manage' ? onClose?.() : onUnlock?.())} />
            )}
            {step === 'send' && (
              <>
                {!!msg && <Text style={[styles.msg, styles.msgErr, { marginBottom: 10 }]}>{msg}</Text>}
                <Big testID="evidence-pin-send" label={busy ? 'Sending…' : 'Send code'} onPress={sendCode} disabled={busy} />
              </>
            )}
            {showPad && want === null && (
              <Big testID="evidence-pin-submit" label="Unlock" onPress={() => digits.length >= 4 && submit(digits)} disabled={digits.length < 4 || waitMs > 0} />
            )}
            {showPad && <Pad onPress={press} disabled={waitMs > 0 && (step === 'enter' || step === 'cur')} />}
          </>
        )}
      </View>
    </View>
  );
}

function Big({ label, onPress, testID, disabled }: { label: string; onPress: () => void; testID: string; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} testID={testID} accessibilityRole="button"
      style={(s) => [styles.btn, disabled && { opacity: 0.5 }, focusRingStyle(s)]}>
      <Text style={styles.btnTxt}>{label}</Text>
    </Pressable>
  );
}

function Choice({ title, sub, tag, on, onPress, meter, testID, disabled }: {
  title: string; sub: string; tag?: string; on: boolean; onPress: () => void; testID: string; disabled?: boolean;
  meter: [number, 'good' | 'mid' | 'low'];
}) {
  const col = meter[1] === 'good' ? '#1d9a57' : meter[1] === 'mid' ? '#E0A526' : '#d9822b';
  return (
    <Pressable onPress={onPress} disabled={disabled} testID={testID}
      accessibilityRole="radio" accessibilityState={{ checked: on, disabled }}
      style={(s) => [styles.choice, on && styles.choiceOn, disabled && { opacity: 0.5 }, focusRingStyle(s)]}>
      <View style={[styles.radio, on && styles.radioOn]} />
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={styles.optTitle}>{title}</Text>
          {!!tag && <Text style={styles.tag}>{tag}</Text>}
        </View>
        <Text style={styles.optSub}>{sub}</Text>
        <View style={styles.meter}>
          {[0, 1, 2].map((i) => <View key={i} style={[styles.bar, i < meter[0] && { backgroundColor: col }]} />)}
        </View>
      </View>
    </Pressable>
  );
}

function Option({ title, sub, onPress, testID, icon, green }: {
  title: string; sub: string; onPress?: () => void; testID?: string; icon?: any; green?: boolean;
}) {
  const inner = (
    <>
      {icon && <Ionicons name={icon} size={22} color={green ? '#1E9E5A' : c.navy} />}
      <View style={{ flex: 1 }}>
        <Text style={styles.optTitle}>{title}</Text>
        <Text style={styles.optSub}>{sub}</Text>
      </View>
      {onPress && <Ionicons name="chevron-forward" size={20} color={c.muted} />}
    </>
  );
  return onPress
    ? <Pressable onPress={onPress} testID={testID} accessibilityRole="button" style={(s) => [styles.option, focusRingStyle(s)]}>{inner}</Pressable>
    : <View style={styles.option}>{inner}</View>;
}

function Pad({ onPress, disabled }: { onPress: (k: string) => void; disabled?: boolean }) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];
  return (
    <View style={[styles.pad, disabled && { opacity: 0.45 }]} testID="evidence-pin-pad" pointerEvents={disabled ? 'none' : 'auto'}>
      {keys.map((k, i) => k === '' ? <View key={i} style={styles.keyBlank} /> : (
        <Pressable
          key={i}
          onPress={() => onPress(k)}
          disabled={disabled}
          style={(s) => [k === 'del' ? styles.keyBlank : styles.key, s.pressed && { opacity: 0.6 }, focusRingStyle(s)]}
          testID={`evidence-pin-key-${k}`}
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

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: c.cream },
  body: { flex: 1, paddingHorizontal: 24, paddingTop: 20, width: '100%', maxWidth: 480, alignSelf: 'center' },
  badge: { width: 60, height: 60, borderRadius: 30, backgroundColor: c.navy, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  badgeOk: { width: 84, height: 84, borderRadius: 42, backgroundColor: '#EDFAF2', alignSelf: 'center', marginTop: 40 },
  title: { fontFamily: theme.fonts.displayBold, fontSize: 24, color: c.ink, marginBottom: 6 },
  sub: { fontFamily: theme.fonts.body, fontSize: 15, lineHeight: 22, color: c.muted, marginBottom: 18 },
  small: { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted, marginTop: 4, lineHeight: 19 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#fff', borderWidth: 1.5, borderColor: '#ECE3D1', borderRadius: 18, padding: 15 },
  choiceOn: { borderColor: c.navy, borderWidth: 2 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: '#C9C0AD' },
  radioOn: { borderWidth: 7, borderColor: c.navy },
  tag: { fontFamily: theme.fonts.bodyBold, fontSize: 11.5, color: '#1d7a46', backgroundColor: '#EDFAF2', borderRadius: 99, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },
  meter: { flexDirection: 'row', gap: 4, marginTop: 8 },
  bar: { flex: 1, height: 5, borderRadius: 3, backgroundColor: '#E7E2D6' },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 16, marginTop: 8, marginBottom: 8 },
  dot: { width: 17, height: 17, borderRadius: 9, borderWidth: 2.5, borderColor: c.navy },
  dotOn: { backgroundColor: c.navy },
  codeRow: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 4, marginBottom: 8 },
  codeBox: { width: 46, height: 58, borderRadius: 13, borderWidth: 1.5, borderColor: '#D6CDB8', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  codeBoxOn: { borderColor: c.navy },
  codeBoxNext: { borderColor: c.gold, borderWidth: 2 },
  codeDigit: { fontFamily: theme.fonts.displayBold, fontSize: 24, color: c.navy },
  msg: { fontFamily: theme.fonts.bodySemiBold, fontSize: 14, color: c.muted, textAlign: 'center', marginTop: 6 },
  msgErr: { color: '#B3261E' },
  link: { alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 12, marginTop: 2 },
  linkTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: c.blue },
  again: { fontFamily: theme.fonts.bodySemiBold, fontSize: 14, color: '#8A96A3', textAlign: 'center', marginTop: 10 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: '#ECE3D1', borderRadius: 16, paddingVertical: 14, paddingHorizontal: 16 },
  optTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 15.5, color: c.ink },
  optSub: { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted, marginTop: 2 },
  btn: { backgroundColor: c.navy, borderRadius: 16, minHeight: 54, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  btnTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 16, color: '#fff' },
  pad: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  key: { width: '31.5%', height: 60, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: '#ECE3D1', alignItems: 'center', justifyContent: 'center' },
  keyBlank: { width: '31.5%', height: 60, alignItems: 'center', justifyContent: 'center' },
  keyTxt: { fontFamily: theme.fonts.displayBold, fontSize: 24, color: c.navy },
});
