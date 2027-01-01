/**
 * "Message language" (24 Dec 2026, Callistus): wherever DHARA is about to write
 * to someone else, the person sending picks the language for them, on a rolling
 * glass wheel (the same one as the time picker).
 *
 *   MessageLanguageChoice  inside a form
 *   PersonLanguageRow      on a saved person's card, to change it any time
 *   MessageLanguageSheet   the wheel itself; also asked before a message is shared
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { focusRingStyle } from '../a11yFocus';
import { BAND_SIZE, Wheel, wheelStyles } from '../familyJourney/TimeWheelPicker';
import { MESSAGE_LANGUAGES, WHATSAPP_LANGUAGES, isMessageLanguage, type MessageLanguage } from '../messageLanguage';
import { isOffered } from '../languages';
import { theme } from '../theme';
import { updateLinkLanguage, type InviteLink } from '../trustedCircle/api';
import { glassSurface } from '../ui/glass';
import { GLASS_LITE } from '../ui/glassGate';

const c = theme.colors;
/** For someone with a DHARA account: the language they picked themselves. */
const THEIR_OWN = 'Their choice';
const nativeOf = (code: MessageLanguage | null) => MESSAGE_LANGUAGES.find((l) => l.code === code)?.native ?? THEIR_OWN;

type SheetProps = {
  visible: boolean;
  title?: string;
  action?: string;
  onClose: () => void;
  testID?: string;
};

function LanguageWheel({ visible, title = 'Message language', action = 'Save', initial, allowOwn, shared, onPick, onClose, testID }: SheetProps & {
  initial: MessageLanguage | null;
  /** Adds "Their choice" (null) as the first line. */
  allowOwn: boolean;
  /** The person shares it themselves, so what DHARA sends does not matter. */
  shared?: boolean;
  onPick: (code: MessageLanguage | null) => void;
}) {
  const insets = useSafeAreaInsets();
  const codes: (MessageLanguage | null)[] = [...(allowOwn ? [null] : []), ...MESSAGE_LANGUAGES.filter((l) => isOffered(l.code) || l.code === initial).map((l) => l.code)];
  const start = Math.max(0, codes.indexOf(initial));
  const [index, setIndex] = useState(start);
  const [mounted, setMounted] = useState(visible);
  const a = useRef(new Animated.Value(0)).current;
  const useNativeDriver = Platform.OS !== 'web';
  useEffect(() => {
    if (visible) {
      setIndex(start);
      setMounted(true);
      a.setValue(0);
      Animated.timing(a, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver }).start();
    } else {
      setMounted(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  const leave = useCallback((then: () => void) => {
    Animated.timing(a, { toValue: 0, duration: 170, easing: Easing.in(Easing.cubic), useNativeDriver }).start(() => then());
  }, [a, useNativeDriver]);
  const cancel = () => leave(onClose);
  const code = codes[index];

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={cancel} statusBarTranslucent>
      <View style={wheelStyles.backdropWrap}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: a }]}>
          {!GLASS_LITE && <BlurView intensity={18} tint="light" style={StyleSheet.absoluteFill} />}
          <View style={[StyleSheet.absoluteFill, wheelStyles.backdropTint]} />
        </Animated.View>
        <Pressable style={StyleSheet.absoluteFill} onPress={cancel} accessibilityRole="button" accessibilityLabel="Close" />
        <Animated.View
          testID={testID}
          style={[
            wheelStyles.card, GLASS_LITE ? glassSurface() : [wheelStyles.clearGlass, s.glass], { marginBottom: insets.bottom },
            {
              opacity: a,
              transform: [
                { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
                { scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) },
              ],
            },
          ]}
        >
          {!GLASS_LITE && <View pointerEvents="none" style={wheelStyles.sheen} />}
          <Text style={wheelStyles.title} accessibilityRole="header">{title}</Text>
          {mounted && (
            <View style={wheelStyles.wheels}>
              <View pointerEvents="none" style={[wheelStyles.band, BAND_SIZE, !GLASS_LITE && wheelStyles.bandGlass]} />
              <Wheel label="Message language" testID={`${testID}-wheel`} width={290} items={codes.map(nativeOf)} index={index} onChange={setIndex} />
            </View>
          )}
          <Text style={s.sheetNote}>{shared ? 'Pick the one they read easily.' : noteFor(code)}</Text>
          <Pressable
            testID={`${testID}-save`}
            style={(st) => [wheelStyles.setBtn, focusRingStyle(st)]}
            onPress={() => leave(() => onPick(code))}
            accessibilityRole="button"
            accessibilityLabel={action}
          >
            <Text style={wheelStyles.setTxt}>{action}</Text>
          </Pressable>
          <Pressable onPress={cancel} testID={`${testID}-cancel`} style={(st) => [wheelStyles.ghost, focusRingStyle(st)]} accessibilityRole="button" accessibilityLabel="Cancel">
            <Text style={wheelStyles.ghostTxt}>Cancel</Text>
          </Pressable>
        </Animated.View>
      </View>
    </Modal>
  );
}

/** WhatsApp has approved wording in ten languages, and not for every message; don't promise more. */
function noteFor(code: MessageLanguage | null): string {
  if (code === 'en') return 'Pick the one they read easily.';
  if (!code) return 'DHARA writes to them in the language they chose in the app. Some WhatsApp messages are still in English.';
  return WHATSAPP_LANGUAGES.includes(code)
    ? 'DHARA writes to them in this language. Some WhatsApp messages are still in English.'
    : 'DHARA writes to them in this language. WhatsApp messages are in English for now.';
}

/** The glass button that shows the language and opens the wheel. */
function LanguagePill({ value, onPress, busy, testID }: {
  value: MessageLanguage | null; onPress: () => void; busy?: boolean; testID: string;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={busy}
      hitSlop={6}
      style={(st) => [wheelStyles.pill, s.pill, focusRingStyle(st)]}
      accessibilityRole="button"
      accessibilityLabel={`Message language: ${nativeOf(value)}. Change`}
      accessibilityState={{ disabled: !!busy, busy: !!busy }}
    >
      <Text style={s.pillTxt} numberOfLines={1}>{nativeOf(value)}</Text>
      {busy
        ? <ActivityIndicator size="small" color={c.muted} />
        : <Ionicons name="chevron-expand" size={15} color={c.muted} />}
    </Pressable>
  );
}

export function MessageLanguageChoice({ value, onChange, shared, testID = 'message-language' }: {
  value: MessageLanguage; shared?: boolean; onChange: (code: MessageLanguage) => void; testID?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={s.choice}>
      <View style={s.row}>
        <Text style={s.label}>Send messages to them in</Text>
        <LanguagePill value={value} onPress={() => setOpen(true)} testID={testID} />
      </View>
      <LanguageWheel
        visible={open} initial={value} allowOwn={false} shared={shared} testID={`${testID}-sheet`}
        onPick={(code) => { setOpen(false); if (code) onChange(code); }}
        onClose={() => setOpen(false)}
      />
    </View>
  );
}

type LinkLanguage = Pick<InviteLink, 'contact_language' | 'chosen_language'>;

export function PersonLanguageRow({ link, token, onSaved, style }: {
  link: LinkLanguage & Pick<InviteLink, 'id' | 'invitee_user_id'>;
  token: string | null;
  onSaved?: (change: LinkLanguage) => void;
  style?: any;
}) {
  // Someone with an account already told DHARA their language; a choice made
  // here is kept beside it, so it can be taken back.
  const hasAccount = !!link.invitee_user_id;
  const saved = hasAccount ? link.chosen_language : (link.contact_language ?? 'en');
  const stored = isMessageLanguage(saved) ? saved : null;
  const [value, setValue] = useState(stored);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => { setValue(stored); }, [stored]);

  const save = async (code: MessageLanguage | null) => {
    setOpen(false);
    if (!token || saving || code === value) return;
    setSaving(true); setFailed(false);
    try {
      await updateLinkLanguage(token, link.id, code);
      setValue(code);
      onSaved?.(hasAccount ? { chosen_language: code } : { contact_language: code });
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={style}>
      <View style={s.row}>
        <Ionicons name="language-outline" size={16} color={c.navy} />
        <Text style={s.rowTxt}>Message language</Text>
        <LanguagePill value={value} onPress={() => setOpen(true)} busy={saving} testID={`person-language-${link.id}`} />
      </View>
      {failed && <Text style={s.error} accessibilityLiveRegion="polite">Could not save the language. Please try again.</Text>}
      <LanguageWheel
        visible={open} initial={value} allowOwn={hasAccount} testID="person-language-sheet"
        onPick={save} onClose={() => setOpen(false)}
      />
    </View>
  );
}

/** Asked just before a message is shared. */
export function MessageLanguageSheet({ initial, onPick, title = 'Which language should the message be in?', testID = 'message-language-sheet', ...sheet }: SheetProps & {
  initial: MessageLanguage; onPick: (code: MessageLanguage) => void;
}) {
  return (
    <LanguageWheel
      {...sheet} title={title} testID={testID} initial={initial} allowOwn={false} shared action="Share"
      onPick={(code) => onPick(code ?? 'en')}
    />
  );
}

const s = StyleSheet.create({
  choice: { marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  label: { flex: 1, fontFamily: theme.fonts.bodySemiBold, fontSize: 13, color: c.ink },
  rowTxt: { flex: 1, fontFamily: theme.fonts.body, fontSize: 13, color: c.muted },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  pillTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.navy, flexShrink: 1 },
  error: { fontFamily: theme.fonts.body, fontSize: 12, color: c.error, marginTop: 2 },
  // A little more white than the time picker: this card has a sentence to read.
  glass: { backgroundColor: 'rgba(255,255,255,0.62)' },
  sheetNote: { fontFamily: theme.fonts.body, fontSize: 13, lineHeight: 19, color: c.ink, textAlign: 'center', minHeight: 57 },
});
