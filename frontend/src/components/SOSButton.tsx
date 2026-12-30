import { useState } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet, Modal } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { UI_V22_P6 } from '@/src/uiV22Flags';
import { dialLabel, dialHint, DIAL_LIST_NOTE } from '@/src/emergencyCopy';
import { openPhone } from '@/src/women/helpActions';

type Helpline = {
  label: string;
  number: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
};

const HELPLINES: Helpline[] = [
  { label: 'Emergency (All-in-one)', number: '112', icon: 'alert-circle' },
  { label: 'Police', number: '100', icon: 'shield' },
  { label: 'Women Helpline', number: '181', icon: 'woman' },
  { label: 'Child Helpline', number: '1098', icon: 'happy' },
  { label: 'Legal Aid (NALSA)', number: '15100', icon: 'briefcase' },
  { label: 'Ambulance', number: '108', icon: 'medkit' },
  { label: 'Cyber Fraud (report fast)', number: '1930', icon: 'laptop' },
  { label: 'Human Rights Commission', number: '14433', icon: 'people' },
];

/** Small round SOS on Me and Settings. Opens the list of helplines. */
export function SOSButton({ testID = 'sos-button' }: { testID?: string }) {
  const [open, setOpen] = useState(false);
  // v2.2 phase 6: status from openPhone() (same line as on Emergency).
  const [dialStatus, setDialStatus] = useState('');

  return (
    <>
      <Pressable testID={testID} style={styles.round} onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel="Open emergency helplines">
        <View style={styles.dot}><Text style={styles.dotText} maxFontSizeMultiplier={1.2}>SOS</Text></View>
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHeader}>
              <Ionicons name="call" size={20} color={theme.colors.error} />
              <Text style={styles.sheetTitle}>Emergency Helplines</Text>
              <Pressable testID="sos-close" onPress={() => setOpen(false)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
                <Ionicons name="close" size={24} color={theme.colors.onSurfaceSecondary} />
              </Pressable>
            </View>
            {/* Scrolls on small phones, so Close and 112 stay in view. */}
            <ScrollView testID="sos-list" style={{ flexShrink: 1 }} bounces={false}>
            {HELPLINES.map((h) => (UI_V22_P6 ? (
              /* v2.2 phase 6: same control as the Emergency 112 button —
                 openPhone() via the Outbound Guard; number stays selectable. */
              <Pressable
                key={h.number}
                testID={`sos-dial-${h.number}`}
                style={styles.row}
                onPress={async () => setDialStatus(await openPhone(h.number))}
                accessibilityRole="button"
                accessibilityLabel={`${dialLabel(h.number)} — ${h.label}`}
                accessibilityHint={dialHint(h.number)}
              >
                <View style={styles.rowIcon}>
                  <Ionicons name={h.icon} size={20} color={theme.colors.error} />
                </View>
                <Text style={styles.rowLabel}>{h.label}</Text>
                <View style={styles.numberPill}>
                  <Text style={styles.numberText} selectable>{h.number}</Text>
                </View>
              </Pressable>
            ) : (
              <View
                key={h.number}
                testID={`sos-dial-${h.number}`}
                style={styles.row}
                accessibilityLabel={`${h.number} — ${h.label}. Calling not yet active.`}
              >
                <View style={styles.rowIcon}>
                  <Ionicons name={h.icon} size={20} color={theme.colors.error} />
                </View>
                <Text style={styles.rowLabel}>{h.label}</Text>
                <View style={styles.numberPill}>
                  <Text style={styles.numberText}>{h.number}</Text>
                </View>
              </View>
            )))}
            {UI_V22_P6 && !!dialStatus && (
              <Text testID="sos-dial-status" style={styles.note} accessibilityLiveRegion="polite" accessibilityRole="alert" selectable>{dialStatus}</Text>
            )}
            <Text style={styles.note}>{UI_V22_P6 ? `${DIAL_LIST_NOTE} Dhara is not an emergency service.` : 'Calling will be enabled in a future update. Dhara is not an emergency service.'}</Text>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  // The same small round red SOS as in the page header (owner, 29 Dec 2026).
  round: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.sosRed, borderWidth: 1, borderColor: theme.colors.sosBorder },
  dotText: { color: '#FFFFFF', fontFamily: theme.fonts.displayBold, fontSize: 11.5, letterSpacing: 0.4 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '92%',
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: theme.radius.lg,
    borderTopRightRadius: theme.radius.lg,
    padding: theme.spacing.lg,
    paddingBottom: theme.spacing.xxl,
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, marginBottom: theme.spacing.md },
  sheetTitle: { flex: 1, fontFamily: theme.fonts.display, fontSize: 16, fontWeight: '700', color: theme.colors.onSurface },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingVertical: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
    minHeight: 52,
  },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFF0F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowLabel: { flex: 1, color: theme.colors.onSurface, fontSize: 13, fontFamily: 'InterSemiBold'},
  numberPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.colors.error,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 6,
  },
  numberText: { color: '#FFFFFF', fontFamily: 'InterExtraBold', fontSize: 12 },
  note: { color: theme.colors.onSurfaceTertiary, fontFamily: 'Inter', fontSize: 12, marginTop: theme.spacing.md, textAlign: 'center' },
});
