/**
 * Me > Take the app tour: a small sheet to replay just one part's guide
 * (Batch A, owner 20 Dec 2026). Picking a part turns that guide back on and
 * opens the screen, where box 1 shows. Women's Shield and Head Out are not
 * listed while the Shield is hidden from Home (Discreet mode).
 */
import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useAuth } from '@/src/auth';
import { theme } from '@/src/theme';
import { FONT_SCALE_CAP } from '@/src/ui/sizeClass';
import { isShieldHiddenOnHome } from '@/src/women/discreetHome';
import { shieldOnHome } from '@/src/shieldFirst';
import { useUserProfile } from '@/src/userProfile';
import { guideLang } from './guideStrings';
import { guideExtra, type GuideExtra } from './guideExtra';
import { GUIDE_HEADOUT, GUIDE_SCREENS, GUIDE_TIPS, resetGuide } from './guideRegistry';

const c = theme.colors;

type Choice = { id: string; label: keyof GuideExtra; icon: any; screens: string[]; tips?: string[]; route: string; shield?: boolean };
const CHOICES: Choice[] = [
  { id: 'home', label: 'tourHome', icon: 'home-outline', screens: ['home'], route: '/(tabs)/home' },
  { id: 'ask', label: 'tourAsk', icon: 'chatbubble-ellipses-outline', screens: ['ask'], route: '/(tabs)' },
  { id: 'headout', label: 'tourHeadOut', icon: 'navigate-outline', screens: GUIDE_HEADOUT, route: '/women/head-out', shield: true },
  { id: 'shield', label: 'tourShield', icon: 'shield-checkmark-outline', screens: ['shield'], route: '/women-shield', shield: true },
  { id: 'all', label: 'tourAll', icon: 'compass-outline', screens: GUIDE_SCREENS, tips: GUIDE_TIPS, route: '/(tabs)/home' },
];

export function TourMenu({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, language } = useAuth();
  const { interests } = useUserProfile();
  const X = guideExtra(language?.code);
  const rtl = guideLang(language?.code).rtl;
  const hidden = isShieldHiddenOnHome();
  const dir = rtl ? ({ textAlign: 'right', writingDirection: 'rtl' } as const) : null;

  const pick = async (ch: Choice) => {
    await resetGuide(ch.screens, ch.tips ?? []);
    onClose();
    if (ch.route === '/(tabs)/home' || ch.route === '/(tabs)') router.navigate(ch.route as any);
    else router.push(ch.route as any);
  };

  return (
    <Modal transparent visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={st.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel={X.close} />
      <View style={[st.sheet, { paddingBottom: 16 + insets.bottom }]} testID="tour-menu">
        <View style={st.grab} />
        <Text style={[st.title, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body} accessibilityRole="header">{X.tourTitle}</Text>
        <Text style={[st.sub, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>{X.tourSub}</Text>
        {CHOICES.filter((ch) => !(ch.shield && hidden) && (ch.id !== 'shield' || shieldOnHome(user, interests))).map((ch) => (
          <Pressable
            key={ch.id}
            onPress={() => { void pick(ch); }}
            accessibilityRole="button"
            testID={`tour-${ch.id}`}
            style={({ pressed }) => [st.row, rtl && { flexDirection: 'row-reverse' }, ch.id === 'all' && st.rowAll, pressed && { opacity: 0.7 }]}
          >
            <View style={[st.icon, ch.id === 'all' && { backgroundColor: c.gold }]}>
              <Ionicons name={ch.icon} size={18} color={c.navy} />
            </View>
            <Text style={[st.label, dir]} maxFontSizeMultiplier={FONT_SCALE_CAP.body}>{X[ch.label]}</Text>
            <Ionicons name={rtl ? 'chevron-back' : 'chevron-forward'} size={18} color="#8A97A6" />
          </Pressable>
        ))}
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(4, 18, 36, 0.5)' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 18, paddingTop: 10 },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: '#D5DCE4', marginBottom: 12 },
  title: { fontSize: 19, fontWeight: '800', color: c.navy },
  sub: { fontSize: 14, color: '#5C6B7A', marginTop: 4, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: '#E4E9EF', marginBottom: 8, minHeight: 52 },
  rowAll: { borderColor: c.gold, backgroundColor: '#FFFBF0' },
  icon: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#FFF4D6', alignItems: 'center', justifyContent: 'center' },
  label: { flex: 1, fontSize: 15.5, fontWeight: '700', color: c.navy },
});
