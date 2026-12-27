/** Visitor help: the list that slides up to pick a language, a state or a country. */
import React, { useState } from 'react';
import { View, Text, Pressable, FlatList, Modal, TextInput, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { UI_REVISION_V1 } from '@/src/designRevision';
import { focusRingStyle } from '@/src/a11yFocus';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { readingDirection } from '@/src/visitor/ui';
import type { Words } from '@/src/visitor/words';

const C = theme.colors;
export type PickerItem = { key: string; label: string; side?: string };

export function PickerSheet({ t, visible, title, items, selected, search, note, onPick, onClose }: {
  t: Words; visible: boolean; title: string; items: PickerItem[]; selected?: string | null;
  search?: boolean; note?: string; onPick: (key: string) => void; onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shown = q ? items.filter((i) => `${i.label} ${i.side || ''}`.toLowerCase().includes(q)) : items;
  const close = () => { setQuery(''); onClose(); };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={close}>
      <View style={[s.overlay, readingDirection(t)]}>
        <SafeAreaView style={s.sheet} edges={['bottom']}>
          <Text style={s.title} accessibilityRole="header">{title}</Text>
          {search && (
            <TextInput
              style={s.search}
              placeholder={t('search')}
              placeholderTextColor={C.onSurfaceTertiary}
              value={query}
              onChangeText={setQuery}
              accessibilityLabel={t('search')}
              testID="visitor-picker-search"
            />
          )}
          <FlatList
            data={shown}
            keyExtractor={(i) => i.key}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={<Text style={s.note}>{t('noMatch')}</Text>}
            ListFooterComponent={note ? <Text style={s.note}>{note}</Text> : undefined}
            renderItem={({ item }) => (
              <Pressable
                style={(st) => [s.item, item.key === selected && s.itemSelected, focusRingStyle(st)]}
                onPress={() => { setQuery(''); onPick(item.key); }}
                accessibilityRole="button"
                accessibilityLabel={item.side ? `${item.label}, ${item.side}` : item.label}
                accessibilityState={{ selected: item.key === selected }}
                testID={`visitor-pick-${item.key}`}
              >
                <Text style={s.itemText}>{item.label}</Text>
                {!!item.side && <Text style={s.itemSide}>{item.side}</Text>}
                {item.key === selected && <Ionicons name="checkmark" size={18} color={C.primary} />}
              </Pressable>
            )}
          />
          <Pressable style={(st) => [s.cancel, focusRingStyle(st)]} onPress={close} accessibilityRole="button" accessibilityLabel={t('cancel')}>
            <Text style={s.cancelText}>{t('cancel')}</Text>
          </Pressable>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '80%' },
  title: { fontSize: 16, fontFamily: 'InterBold', color: C.primary, padding: 18, paddingBottom: 10 },
  search: {
    margin: 12, marginTop: 0, paddingHorizontal: 14, paddingVertical: 12, minHeight: UI_REVISION_V1 ? 48 : undefined,
    backgroundColor: C.background, borderRadius: 10, borderWidth: 1, borderColor: C.border,
    fontFamily: 'Inter', fontSize: 16, color: C.onSurface,
  },
  item: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: C.divider, minHeight: UI_REVISION_V1 ? 48 : undefined,
  },
  itemSelected: { backgroundColor: C.navySoft },
  itemText: { flex: 1, fontSize: 14, color: C.onSurface, fontFamily: 'InterSemiBold' },
  itemSide: { fontFamily: 'Inter', fontSize: 13, color: C.onSurfaceSecondary },
  note: { fontFamily: 'Inter', fontSize: 13, lineHeight: 19, color: C.onSurfaceSecondary, padding: 18 },
  cancel: { padding: 18, alignItems: 'center', justifyContent: 'center', minHeight: UI_REVISION_V1 ? 48 : undefined },
  cancelText: { fontSize: 14, color: C.error, fontFamily: 'InterSemiBold' },
});
