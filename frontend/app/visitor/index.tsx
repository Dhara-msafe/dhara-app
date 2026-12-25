/**
 * Visitor help: pick a language and the state you are in. No account needed.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { TOURIST_LANGUAGES, INDIAN_STATES, loadVisitorSession, saveVisitorSession, type VisitorLang } from '@/src/visitor/session';
import { PickerSheet } from '@/src/visitor/PickerSheet';
import { Btn, VisitorPage } from '@/src/visitor/ui';
import { visitorWords } from '@/src/visitor/words';
import { UI_REVISION_V1 } from '@/src/designRevision';
import { focusRingStyle } from '@/src/a11yFocus';

const C = theme.colors;

export default function VisitorSetup() {
  const router = useRouter();
  const [selectedLang, setSelectedLang] = useState<VisitorLang>(TOURIST_LANGUAGES[0]);
  // B-86: starts empty and must be picked, so nobody silently gets another
  // state's language. Only a state this person picked before is filled in.
  const [selectedState, setSelectedState] = useState<typeof INDIAN_STATES[number] | null>(null);
  const [showLangPicker, setShowLangPicker] = useState(false);
  const [showStatePicker, setShowStatePicker] = useState(false);
  const t = visitorWords(selectedLang.code);

  useEffect(() => {
    loadVisitorSession().then((saved) => {
      if (!saved) return;
      setSelectedLang(TOURIST_LANGUAGES.find((l) => l.code === saved.touristLang.code) || TOURIST_LANGUAGES[0]);
      setSelectedState(INDIAN_STATES.find((st) => st.code === saved.indianState) || null);
    });
  }, []);

  const proceed = useCallback(async () => {
    if (!selectedState) {
      setShowStatePicker(true);
      return;
    }
    await saveVisitorSession({
      touristLang: selectedLang,
      indianState: selectedState.code,
      indianStateName: selectedState.name,
      createdAt: new Date().toISOString(),
    });
    router.push('/visitor/intent');
  }, [selectedLang, selectedState, router]);

  return (
    <VisitorPage t={t} title="title">
      <View style={s.hero}>
        <Ionicons name="globe-outline" size={36} color={C.gold} />
        <Text style={s.heroTitle} accessibilityRole="header">{t('welcome')}</Text>
        <Text style={s.heroSub}>{t('intro')}</Text>
      </View>

      <Text style={s.label}>{t('yourLang')}</Text>
      <Pressable
        style={(st) => [s.picker, focusRingStyle(st)]}
        onPress={() => setShowLangPicker(true)}
        accessibilityRole="button"
        accessibilityLabel={`${t('yourLang')}: ${selectedLang.native}`}
        testID="visitor-language"
      >
        <Ionicons name="language-outline" size={18} color={C.primary} />
        <Text style={s.pickerText}>{selectedLang.native}</Text>
        <Ionicons name="chevron-down" size={18} color={C.primary} />
      </Pressable>

      <Text style={s.label}>{t('yourState')}</Text>
      <Pressable
        style={(st) => [s.picker, focusRingStyle(st)]}
        onPress={() => setShowStatePicker(true)}
        accessibilityRole="button"
        accessibilityLabel={`${t('yourState')} ${selectedState ? selectedState.name : t('pickState')}`}
        testID="visitor-state"
      >
        <Ionicons name="location-outline" size={18} color={C.primary} />
        <Text style={[s.pickerText, !selectedState && s.pickerPlaceholder]}>
          {selectedState ? selectedState.name : t('pickState')}
        </Text>
        <Ionicons name="chevron-down" size={18} color={C.primary} />
      </Pressable>

      <View style={s.note}>
        <Ionicons name="volume-high-outline" size={20} color={C.primary} />
        <Text style={s.noteText}>{t('voiceNote')}</Text>
      </View>

      <Btn label={t('getHelp')} icon={t.rtl ? 'arrow-back' : 'arrow-forward'} color={C.gold} textColor={C.primary} onPress={proceed} testID="visitor-get-help" />

      <PickerSheet
        t={t}
        visible={showLangPicker}
        title={t('yourLang')}
        items={TOURIST_LANGUAGES.map((l) => ({ key: l.code, label: l.native, side: l.label }))}
        selected={selectedLang.code}
        onPick={(key) => { setSelectedLang(TOURIST_LANGUAGES.find((l) => l.code === key)!); setShowLangPicker(false); }}
        onClose={() => setShowLangPicker(false)}
      />
      <PickerSheet
        t={t}
        visible={showStatePicker}
        title={t('pickState')}
        items={INDIAN_STATES.map((st) => ({ key: st.code, label: st.name }))}
        selected={selectedState?.code}
        search
        onPick={(key) => { setSelectedState(INDIAN_STATES.find((st) => st.code === key)!); setShowStatePicker(false); }}
        onClose={() => setShowStatePicker(false)}
      />
    </VisitorPage>
  );
}

const s = StyleSheet.create({
  hero: { backgroundColor: C.primary, borderRadius: 20, padding: 18, alignItems: 'center', marginBottom: 18, gap: 8 },
  heroTitle: { fontSize: 21, fontFamily: 'InterExtraBold', color: '#fff', textAlign: 'center' },
  heroSub: { fontFamily: 'Inter', fontSize: 13, color: '#D2E1FD', textAlign: 'center', lineHeight: 19 },
  label: { fontSize: 14, fontFamily: 'InterBold', color: C.primary, marginBottom: 8 },
  picker: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16,
    backgroundColor: C.surface, borderRadius: 12, padding: 14, borderWidth: 1.5, borderColor: C.border,
    minHeight: UI_REVISION_V1 ? 48 : undefined,
  },
  pickerText: { flex: 1, fontSize: 14, color: C.onSurface, fontFamily: 'InterSemiBold' },
  pickerPlaceholder: { color: C.onSurfaceSecondary, fontFamily: 'InterMedium' },
  note: {
    flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 6,
    backgroundColor: C.surface, borderRadius: 12, padding: 14, borderWidth: 1, borderColor: C.divider,
  },
  noteText: { flex: 1, fontFamily: 'Inter', fontSize: 13, color: C.onSurface, lineHeight: 19 },
});
