/**
 * "Message language" (24 Dec 2026, Callistus): wherever DHARA is about to write
 * to someone else, the person sending picks the language for them. Asking here
 * is the only way to know it for people without a DHARA account.
 *
 *   MessageLanguageChoice  the three buttons, inside a form
 *   PersonLanguageRow      on a saved person's card, to change it later
 *   MessageLanguageSheet   asked just before a message is shared
 */
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { focusRingStyle } from '../a11yFocus';
import { MESSAGE_LANGUAGES, isMessageLanguage, type MessageLanguage } from '../messageLanguage';
import { theme } from '../theme';
import { updateLinkLanguage, type InviteLink } from '../trustedCircle/api';

const c = theme.colors;

function Buttons({ value, onPick, disabled, testID }: {
  value: MessageLanguage | null; onPick: (code: MessageLanguage) => void; disabled?: boolean; testID: string;
}) {
  return (
    <View style={s.buttons} accessibilityRole="radiogroup" accessibilityLabel="Message language">
      {MESSAGE_LANGUAGES.map(({ code, native }) => {
        const on = code === value;
        return (
          <Pressable
            key={code}
            testID={`${testID}-${code}`}
            disabled={disabled}
            onPress={() => onPick(code)}
            style={(st) => [s.button, on && s.buttonOn, disabled && { opacity: 0.6 }, focusRingStyle(st)]}
            accessibilityRole="radio"
            accessibilityLabel={native}
            accessibilityState={{ checked: on, disabled: !!disabled }}
          >
            <Text style={[s.buttonTxt, on && s.buttonTxtOn]}>{native}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** WhatsApp has only English wording approved so far; say so instead of promising more. */
function WhatsAppNote({ code }: { code: MessageLanguage | null }) {
  if (!code || code === 'en') return null;
  return <Text style={s.note}>Emails go in this language. WhatsApp messages are in English for now.</Text>;
}

export function MessageLanguageChoice({ value, onChange, testID = 'message-language' }: {
  value: MessageLanguage; onChange: (code: MessageLanguage) => void; testID?: string;
}) {
  return (
    <View style={s.choice} testID={testID}>
      <Text style={s.label}>Send messages to them in</Text>
      <Buttons value={value} onPick={onChange} testID={testID} />
      <WhatsAppNote code={value} />
    </View>
  );
}

export function PersonLanguageRow({ link, token, onSaved, style }: {
  link: Pick<InviteLink, 'id' | 'contact_language' | 'invitee_user_id'>;
  token: string | null;
  onSaved?: (code: MessageLanguage) => void;
  style?: any;
}) {
  const stored = isMessageLanguage(link.contact_language) ? link.contact_language : null;
  const [value, setValue] = useState(stored);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => { setValue(stored); }, [stored]);

  // Someone with the app already told DHARA their language.
  if (link.invitee_user_id) {
    return <Text testID={`person-language-${link.id}`} style={[s.rowTxt, style]}>Messages: in the language they chose in DHARA</Text>;
  }

  const save = async (code: MessageLanguage) => {
    if (!token || saving) return;
    setSaving(true); setFailed(false);
    try {
      await updateLinkLanguage(token, link.id, code);
      setValue(code); setOpen(false);
      onSaved?.(code);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };
  const shown = MESSAGE_LANGUAGES.find((l) => l.code === (value ?? 'en'))!.native;

  return (
    <View style={style}>
      <Pressable
        testID={`person-language-${link.id}`}
        onPress={() => setOpen((o) => !o)}
        hitSlop={6}
        style={(st) => [s.row, focusRingStyle(st)]}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Ionicons name="language-outline" size={16} color={c.navy} />
        <Text style={s.rowTxt}>Message language</Text>
        <Text style={s.rowValue}>{shown}</Text>
        {saving
          ? <ActivityIndicator size="small" color={c.muted} />
          : <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={15} color={c.muted} />}
      </Pressable>
      {open && (
        <View style={s.rowOpen}>
          <Buttons value={value} onPick={save} disabled={saving} testID={`person-language-${link.id}`} />
          <WhatsAppNote code={value} />
        </View>
      )}
      {failed && <Text style={s.error} accessibilityLiveRegion="polite">Could not save the language. Please try again.</Text>}
    </View>
  );
}

export function MessageLanguageSheet({ visible, onPick, onClose, testID = 'message-language-sheet' }: {
  visible: boolean; onPick: (code: MessageLanguage) => void; onClose: () => void; testID?: string;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
      <View style={[s.sheet, { paddingBottom: 20 + insets.bottom }]} testID={testID}>
        <View style={s.grab} />
        <Text style={s.title} accessibilityRole="header">Which language should the message be in?</Text>
        <Text style={s.sub}>Pick the one they read easily.</Text>
        <Buttons value={null} onPick={onPick} testID={testID} />
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  choice: { marginBottom: 10, gap: 6 },
  label: { fontFamily: theme.fonts.bodySemiBold, fontSize: 13, color: c.ink },
  buttons: { flexDirection: 'row', gap: 8 },
  button: {
    flex: 1, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6,
  },
  buttonOn: { backgroundColor: c.navy, borderColor: c.navy },
  buttonTxt: { fontFamily: theme.fonts.bodySemiBold, fontSize: 14, color: c.ink },
  buttonTxtOn: { color: '#fff' },
  note: { fontFamily: theme.fonts.body, fontSize: 12, lineHeight: 17, color: c.muted },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36 },
  rowTxt: { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted },
  rowValue: { flex: 1, textAlign: 'right', fontFamily: theme.fonts.bodySemiBold, fontSize: 13, color: c.navy },
  rowOpen: { gap: 6, paddingTop: 8, paddingBottom: 6 },
  error: { fontFamily: theme.fonts.body, fontSize: 12, color: c.error, marginTop: 2 },
  backdrop: { flex: 1, backgroundColor: 'rgba(4, 18, 36, 0.5)' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 18, paddingTop: 10 },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.lines, marginBottom: 14 },
  title: { fontFamily: theme.fonts.bodyBold, fontSize: 17, color: c.navy },
  sub: { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted, marginTop: 4, marginBottom: 14 },
});
