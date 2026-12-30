/** Short privacy notice: four main points, then rows that open to the full text. */
import React, { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { focusRingStyle } from '@/src/a11yFocus';
import { consentStyles as styles } from '@/src/consentStyles';

export type NoticeItem = { id: string; text: string };
export type NoticeRow = { id: string; heading: string; sub: string; items: NoticeItem[] };

const POINT_ICONS = ['chatbubble-outline', 'location-outline', 'shield-outline', 'trash-outline'] as const;
const navy = theme.colors.navy;

/** "Label - reason" shows the label in bold with the reason below it. */
export function splitNoticeItem(text: string): { label: string | null; body: string } {
  const at = text.indexOf(' - ');
  if (at < 0) return { label: null, body: text };
  const body = text.slice(at + 3);
  return { label: text.slice(0, at), body: body.charAt(0).toUpperCase() + body.slice(1) };
}

export function ConsentPoints({ points }: { points: string[] }) {
  return (
    <View style={styles.points}>
      {points.map((point, i) => (
        <View key={point} style={styles.pointRow}>
          <Ionicons name={POINT_ICONS[i] ?? 'checkmark-outline'} size={20} color={navy} />
          <Text testID={`consent-point-${i}`} style={styles.pointText}>{point}</Text>
        </View>
      ))}
    </View>
  );
}

export function ConsentNoticeRows({ rows }: { rows: NoticeRow[] }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return (
    <View style={styles.noticeCard}>
      {rows.map((row, i) => {
        const isOpen = !!open[row.id];
        return (
          <View key={row.id} style={i > 0 && styles.noticeRowBorder}>
            <Pressable testID={`consent-row-${row.id}`} accessibilityRole="button"
              accessibilityLabel={`${row.heading}. ${row.sub}`}
              aria-expanded={isOpen} accessibilityState={{ expanded: isOpen }}
              onPress={() => setOpen(o => ({ ...o, [row.id]: !o[row.id] }))}
              style={(s) => [styles.noticeRow, s.pressed && styles.pressed, focusRingStyle(s)]}>
              <View style={styles.noticeRowText}>
                <Text testID={`consent-${row.id}-heading`} style={styles.noticeHeading}>{row.heading}</Text>
                {!isOpen && <Text style={styles.noticeSub}>{row.sub}</Text>}
              </View>
              <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={18} color={navy} />
            </Pressable>
            {isOpen && (
              <View testID={`consent-${row.id}-body`} style={styles.noticeBody}>
                {row.items.map(item => {
                  const { label, body } = splitNoticeItem(item.text);
                  return (
                    <View key={item.id} testID={item.id}>
                      {label !== null && <Text style={styles.noticeItemLabel}>{label}</Text>}
                      <Text style={styles.bodyText}>{body}</Text>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}
