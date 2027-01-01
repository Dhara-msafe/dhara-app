/**
 * "Report" under anything the AI wrote: Ask answers, complaint drafts, scan
 * results and reply letters, translations.
 *
 * Google Play's AI-generated content policy asks for a way to report a bad AI
 * answer without leaving the app. Reports go to POST /api/chat/report-answer
 * and show on the admin dashboard, Ask DHARA tab.
 */
import React, { useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { Ionicons } from '@expo/vector-icons';
import { API_BASE } from '@/src/auth';
import { theme } from '@/src/theme';
import { focusRingStyle } from '@/src/a11yFocus';
import { fetchWithTimeout } from '@/src/utils/fetchTimeout';
import { REPORT_REASONS, REPORT_WORDS, type ReportKind, type ReportReason } from './reportReasons';

const c = theme.colors;

type Props = {
  messageId: string;
  answer: string;
  question?: string;
  sessionId?: string | null;
  token: string | null;
  language: string;
  /** What the AI wrote: an answer in Ask unless said otherwise. */
  kind?: ReportKind;
};

export function ReportAnswer({ messageId, answer, question, sessionId, token, language, kind = 'answer' }: Props) {
  const words = REPORT_WORDS[kind];
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'failed' | 'sent'>('idle');
  const sent = state === 'sent';

  const send = async () => {
    if (!reason || state === 'sending') return;
    setState('sending');
    try {
      const res = await fetchWithTimeout(`${API_BASE}/api/chat/report-answer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          kind, reason, answer, question: question || '', note, session_id: sessionId || null, language, platform: Platform.OS,
        }),
      });
      setState(res.ok ? 'sent' : 'failed');
    } catch {
      setState('failed');
    }
  };

  if (!token || !answer.trim()) return null;

  return (
    <>
      <Pressable
        testID={`report-${messageId}`}
        style={(s) => [styles.link, focusRingStyle(s)]}
        onPress={() => setOpen(true)}
        disabled={sent && !open}
        accessibilityRole="button"
        accessibilityLabel={sent ? 'Reported' : words.link}
        accessibilityState={{ disabled: sent }}
      >
        <Ionicons name={sent ? 'checkmark-circle-outline' : 'flag-outline'} size={16} color={c.muted} />
        <Text style={styles.linkText}>{sent ? 'Reported' : kind === 'answer' ? 'Report' : words.link}</Text>
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <KeyboardAvoidingView style={styles.backdrop} behavior="padding">
          <View style={styles.sheet} testID="report-answer-sheet" accessibilityViewIsModal>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
              {sent ? (
                <>
                  <Ionicons name="checkmark-circle" size={36} color={c.verifiedGreen} style={{ alignSelf: 'center' }} />
                  <Text style={styles.title} testID="report-answer-thanks">{words.thanks}</Text>
                  <Pressable testID="report-answer-close" style={(s) => [styles.send, focusRingStyle(s)]} onPress={() => setOpen(false)} accessibilityRole="button">
                    <Text style={styles.sendText}>Close</Text>
                  </Pressable>
                </>
              ) : (
                <>
                  <Text style={styles.title} accessibilityRole="header">{words.title}</Text>
                  {REPORT_REASONS.map((r) => (
                    <Pressable
                      key={r.key}
                      testID={`report-reason-${r.key}`}
                      style={(s) => [styles.reason, reason === r.key && styles.reasonOn, focusRingStyle(s)]}
                      onPress={() => setReason(r.key)}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: reason === r.key }}
                    >
                      <Ionicons name={reason === r.key ? 'radio-button-on' : 'radio-button-off'} size={20} color={c.navy} />
                      <Text style={styles.reasonText}>{r.label}</Text>
                    </Pressable>
                  ))}
                  <TextInput
                    testID="report-answer-note"
                    style={styles.note}
                    value={note}
                    onChangeText={setNote}
                    placeholder="Tell us more (optional)"
                    placeholderTextColor={c.muted}
                    accessibilityLabel="Tell us more (optional)"
                    multiline
                    maxLength={1000}
                  />
                  <Text style={styles.small}>{words.sees}</Text>
                  {state === 'failed' && (
                    <Text style={styles.error} testID="report-answer-error" accessibilityLiveRegion="polite">Could not send the report. Please try again.</Text>
                  )}
                  <Pressable
                    testID="report-answer-send"
                    style={(s) => [styles.send, !reason && { opacity: 0.45 }, focusRingStyle(s)]}
                    onPress={() => { void send(); }}
                    disabled={!reason || state === 'sending'}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !reason || state === 'sending' }}
                  >
                    {state === 'sending' ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.sendText}>Send report</Text>}
                  </Pressable>
                  <Pressable testID="report-answer-cancel" style={(s) => [styles.cancel, focusRingStyle(s)]} onPress={() => setOpen(false)} accessibilityRole="button">
                    <Text style={styles.cancelText}>Cancel</Text>
                  </Pressable>
                </>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  link: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, minHeight: 44, paddingRight: 12, marginTop: 4 },
  linkText: { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted },
  backdrop: { flex: 1, backgroundColor: 'rgba(16,24,40,0.5)', justifyContent: 'center', padding: 20 },
  sheet: { backgroundColor: c.surface, borderRadius: 16, maxHeight: '92%', width: '100%', maxWidth: 440, alignSelf: 'center' },
  body: { padding: 20, gap: 10 },
  title: { fontFamily: theme.fonts.bodyBold, fontSize: 18, lineHeight: 25, color: c.ink, textAlign: 'center' },
  reason: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 12, borderWidth: 1, borderColor: c.border, borderRadius: 12 },
  reasonOn: { borderColor: c.navy },
  reasonText: { flex: 1, minWidth: 0, fontFamily: theme.fonts.body, fontSize: 15, color: c.ink },
  note: { minHeight: 76, borderWidth: 1, borderColor: c.border, borderRadius: 12, padding: 12, fontFamily: theme.fonts.body, fontSize: 15, color: c.ink, textAlignVertical: 'top' },
  small: { fontFamily: theme.fonts.body, fontSize: 13, lineHeight: 18, color: c.muted },
  error: { fontFamily: theme.fonts.body, fontSize: 14, color: c.emergencyRed },
  send: { minHeight: 48, borderRadius: 12, backgroundColor: c.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  sendText: { fontFamily: theme.fonts.bodyBold, fontSize: 15, color: '#fff' },
  cancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  cancelText: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.muted },
});
