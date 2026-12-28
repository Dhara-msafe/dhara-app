/**
 * FIR Draft Result Screen (v3.4 — P0-Fix1: draft loaded from server, not URL)
 * Displays the generated FIR complaint letter with share/export options.
 */

import React, { useState, useCallback, useEffect } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, ActivityIndicator, Platform, Alert, Clipboard } from 'react-native';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { PageTitleRow } from '@/src/ui/PageTitleRow';
import { Ionicons } from '@expo/vector-icons';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE, useAuth } from '@/src/auth';
import { TextAsWritten } from '@/src/lang/components';
import { theme } from '@/src/theme';
import { complaintParts, complaintPrintHtml, isSubject } from '@/src/letterHtml';
import { printHtml } from '@/src/letterPdf';
import { extraLetter, handOver, phoneStolen, spAnswers, type ComplaintSession } from '@/src/fir/complaintLetters';
import FirSectionDrawer, { SectionItem, DroppedSection } from '@/src/components/FirSectionDrawer';

import { openExternal, shareExternal } from '@/src/outbound';
// NF-UI-REV-11 (Group I, DHARA UI Revision v2.2.1): presentation-only
// rollback flag + visible keyboard-focus ring + missing a11y labels. No
// draft-fetch/share/export/PDF logic changes.
import { UI_REVISION_V1 } from '@/src/designRevision';
import { focusRingStyle } from '@/src/a11yFocus';
// ── Theme ─────────────────────────────────────────────────────────────────────
const NAVY   = theme.colors.primary;
const GOLD   = theme.colors.gold;
const CREAM  = theme.colors.surfaceSecondary;
const SURFACE = theme.colors.surface;
const MUTED  = theme.colors.onSurfaceSecondary;
const BORDER = theme.colors.border;
const RED    = theme.colors.error;

const HELPLINES = [
  // B-117: this list must agree with the FIR letter's own footer, which
  // always cites the unified emergency number (112), never the legacy
  // standalone police line (100) — a citizen reading the result page and
  // the letter side by side must not see two different numbers for the
  // same thing.
  { label: 'Police / Emergency', number: '112', icon: 'shield-outline' },
  { label: 'Women Helpline', number: '181',   icon: 'woman-outline' },
  { label: 'NALSA Legal Aid',number: '15100', icon: 'briefcase-outline' },
  { label: 'Cybercrime',     number: '1930',  icon: 'laptop-outline' },
  { label: 'Childline',      number: '1098',  icon: 'people-outline' },
];

export default function FIRResult() {
  const params = useLocalSearchParams<{ sessionId?: string }>();
  const router = useRouter();
  const { token } = useAuth();

  // P0-Fix1: draft is fetched from the server, never from URL params
  const [draftText, setDraftText] = useState('');
  // What leaves the app: the same letter without the draft note
  const [letterText, setLetterText] = useState('');
  const [draftLoading, setDraftLoading] = useState(true);
  const [draftError, setDraftError] = useState('');
  const [copyDone, setCopyDone] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const sessionId = params.sessionId || '';

  // Fetch draft securely from the server
  useEffect(() => {
    if (!sessionId) {
      setDraftError('Session ID missing. Please go back and try again.');
      setDraftLoading(false);
      return;
    }
    // Runs again once the sign-in is read back after a page reload: the first
    // try, made without it, must not leave its error on the screen.
    let current = true;
    const fetchDraft = async () => {
      setDraftError('');
      setDraftLoading(true);
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = `Bearer ${token}`;
        const res = await fetch(`${API_BASE}/api/fir/session/${sessionId}/draft`, { headers });
        if (!current) return;
        if (res.status === 403) {
          setDraftError('Access denied. This draft belongs to another account.');
          return;
        }
        if (res.status === 404) {
          setDraftError('Draft not found. The interview may not be complete.');
          return;
        }
        if (!res.ok) throw new Error(`Server error: ${res.status}`);
        const data = await res.json();
        setDraftText(data.draft_text || '');
        setLetterText(data.letter_text || data.draft_text || '');
        // P0-Fix1e: clear local interview state after successful draft load
        await AsyncStorage.removeItem('fir_draft_state').catch(() => {});
        await AsyncStorage.removeItem('gk_fir_session').catch(() => {});
      } catch (e: any) {
        if (current) setDraftError('Could not load your draft. Please check your connection and try again.');
      } finally {
        if (current) setDraftLoading(false);
      }
    };
    fetchDraft();
    return () => { current = false; };
  }, [sessionId, token]);

  // Issue 9: Section drawer state
  const [showSectionDrawer, setShowSectionDrawer] = useState(false);
  const [suggestedSections, setSuggestedSections] = useState<SectionItem[]>([]);
  const [droppedSections, setDroppedSections] = useState<DroppedSection[]>([]);
  const [complaint, setComplaint] = useState<ComplaintSession | null>(null);
  const extra = complaint && extraLetter(complaint);

  // Load sections from session on mount
  useEffect(() => {
    if (!sessionId) return;
    const loadSections = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/fir/session/${sessionId}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        if (!res.ok) return;
        const sess = await res.json();
        setComplaint(sess);
        if (sess.suggested_sections?.length > 0) {
          setSuggestedSections(sess.suggested_sections);
        }
        if (sess.dropped_sections?.length > 0) {
          setDroppedSections(sess.dropped_sections);
        }
      } catch { /* best effort */ }
    };
    loadSections();
  }, [sessionId, token]);

  // ── Copy to clipboard ──────────────────────────────────────────────────────
  const handleCopy = useCallback(() => {
    if (!letterText) return;
    if (Platform.OS === 'web') {
      navigator.clipboard?.writeText(letterText).catch(() => {});
    } else {
      Clipboard.setString(letterText);
    }
    setCopyDone(true);
    setTimeout(() => setCopyDone(false), 2500);
  }, [letterText]);

  // ── Print ──────────────────────────────────────────────────────────────────
  const handlePrint = useCallback(async () => {
    if (!letterText) return;
    try {
      await printHtml(complaintPrintHtml('Police Complaint', letterText));
    } catch {
      Alert.alert('Print unavailable', 'Use Download PDF instead.');
    }
  }, [letterText]);

  // ── Share as text ──────────────────────────────────────────────────────────
  const handleShare = useCallback(async () => {
    if (!letterText) return;
    setSharing(true);
    try {
      await shareExternal({ message: letterText, title: 'Police Complaint' });
    } catch {
      Alert.alert('Share failed', 'Could not share the draft.');
    } finally {
      setSharing(false);
    }
  }, [letterText]);

  // ── Export as .txt file ────────────────────────────────────────────────────
  const handleExport = useCallback(async () => {
    if (!letterText) return;
    if (Platform.OS === 'web') {
      const blob = new Blob([letterText], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'Police_Complaint.txt';
      a.click();
      URL.revokeObjectURL(url);
      return;
    }
    try {
      const dir = FileSystem.documentDirectory || FileSystem.cacheDirectory;
      if (!dir) throw new Error('No directory available');
      const fileUri = dir + `Police_Complaint_${Date.now()}.txt`;
      await FileSystem.writeAsStringAsync(fileUri, letterText, { encoding: FileSystem.EncodingType.UTF8 });
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(fileUri, { mimeType: 'text/plain', dialogTitle: 'Save complaint' });
      } else {
        Alert.alert('Saved', 'Draft exported successfully.');
      }
    } catch {
      Alert.alert('Export failed', 'Could not export the draft. Use Share instead.');
    }
  }, [letterText]);

  // ── v3.3: Download PDF ────────────────────────────────────────────────────
  const handleDownloadPdf = useCallback(async () => {
    if (!sessionId) {
      Alert.alert('Session not found', 'Cannot generate PDF without session ID.');
      return;
    }
    setDownloadingPdf(true);
    try {
      const pdfUrl = `${API_BASE}/api/fir/session/${sessionId}/draft.pdf`;
      if (Platform.OS === 'web') {
        // Can't attach an Authorization header to a plain URL navigation —
        // fetch the PDF as a blob with the header, then open that blob.
        const res = await fetch(pdfUrl, { headers: token ? { Authorization: `Bearer ${token}` } : undefined });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        openExternal(blobUrl);
        return;
      }
      const dir = FileSystem.cacheDirectory || FileSystem.documentDirectory;
      if (!dir) throw new Error('No directory');
      const fileUri = dir + `Police_Complaint_${sessionId.slice(0, 8)}.pdf`;
      const dl = await FileSystem.downloadAsync(pdfUrl, fileUri, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (dl.status === 200) {
        const canShare = await Sharing.isAvailableAsync();
        if (canShare) {
          await Sharing.shareAsync(dl.uri, { mimeType: 'application/pdf', dialogTitle: 'Save complaint PDF' });
        } else {
          Alert.alert('Saved', 'PDF saved to device.');
        }
      } else {
        throw new Error(`HTTP ${dl.status}`);
      }
    } catch (e: any) {
      Alert.alert('PDF Error', e?.message || 'Could not generate PDF. Try Export .txt instead.');
    } finally {
      setDownloadingPdf(false);
    }
  }, [sessionId, token]);

  if (draftLoading) {
    return (
      <SafeAreaView edges={['bottom']} testID="fir-result-loading" style={styles.root}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={NAVY} />
          <Text style={styles.loadingText}>Loading your draft…</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (draftError || !draftText) {
    return (
      <SafeAreaView edges={['bottom']} testID="fir-result-error" style={styles.root}>
        <PageTitleRow title="FIR draft" onBack={() => router.back()} backTestID="fir-result-error-back-top" testID="fir-result-error-title-row" />
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={48} color={RED} />
          <Text style={[styles.loadingText, { color: RED, marginTop: 12 }]}>{draftError || 'Draft could not be loaded.'}</Text>
          <Pressable testID="fir-result-error-back" onPress={() => router.back()} style={(s) => [{ marginTop: 20, padding: 12, backgroundColor: NAVY, borderRadius: 8, minHeight: UI_REVISION_V1 ? 48 : undefined, justifyContent: 'center' }, focusRingStyle(s)]} accessibilityRole="button" accessibilityLabel="Go back">
            <Text style={{ color: '#fff', fontFamily: 'InterSemiBold'}}>← Go Back</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['bottom']} testID="fir-result-screen" style={styles.root}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable testID="fir-result-back" accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} style={(s) => [styles.backBtn, focusRingStyle(s)]} hitSlop={12}>
          <Ionicons name="chevron-back" size={24} color={SURFACE} />
        </Pressable>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>Your complaint draft</Text>
          <Text style={styles.headerSub}>Check it and sign it before you use it</Text>
        </View>
        {/* Issue 9: Section menu button */}
        {suggestedSections.length > 0 && (
          <Pressable
            testID="fir-result-sections-menu" onPress={() => setShowSectionDrawer(true)}
            style={(s) => [styles.sectionMenuBtn, focusRingStyle(s)]}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Open suggested legal sections"
          >
            <Ionicons name="list-outline" size={22} color={GOLD} />
          </Pressable>
        )}
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {/* Disclaimer banner */}
        <View style={styles.disclaimerCard}>
          <Ionicons name="alert-circle" size={18} color={RED} />
          <Text style={styles.disclaimerText}>
            <Text style={{ fontFamily: 'InterBold'}}>CITIZEN DRAFT — NOT A REGISTERED FIR.</Text>
            {' '}Not a government document. Check it, sign it, and give it at the police station for official registration under Section 173(1) BNSS.
          </Text>
        </View>

        {/* Zero FIR note */}
        <View style={styles.zeroFirCard}>
          <Ionicons name="information-circle" size={18} color={NAVY} />
          <Text style={styles.zeroFirText}>
            <Text style={{ fontFamily: 'InterBold'}}>Zero FIR Right: </Text>
            You can give this complaint at any police station in India, even if the incident happened in another area (Section 173(1) BNSS).
          </Text>
        </View>

        {/* Issue 9: Sections summary badge (if sections available) */}
        {suggestedSections.length > 0 && (
          <Pressable testID="fir-result-sections-summary" style={(s) => [styles.sectionsSummaryCard, focusRingStyle(s)]} onPress={() => setShowSectionDrawer(true)} accessibilityRole="button" accessibilityLabel={`${suggestedSections.length} BNS section${suggestedSections.length !== 1 ? 's' : ''} suggested${droppedSections.length > 0 ? `, ${droppedSections.length} not applicable` : ''}`}>
            <Ionicons name="library-outline" size={16} color={NAVY} />
            <Text style={styles.sectionsSummaryText}>
              {suggestedSections.length} BNS section{suggestedSections.length !== 1 ? 's' : ''} suggested
              {droppedSections.length > 0 ? ` · ${droppedSections.length} not applicable` : ''}
            </Text>
            <Ionicons name="chevron-forward" size={16} color={MUTED} />
          </Pressable>
        )}

        {/* Draft text */}
        <View style={styles.draftCard}>
          <View style={styles.draftHeader}>
            <Ionicons name="document-text-outline" size={18} color={NAVY} />
            <Text style={styles.draftTitle}>Complaint letter (draft)</Text>
          </View>
          <View testID="fir-result-draft-text" style={styles.paper}>
            {complaintParts(letterText).map((part, n) => (
              <View key={n} style={[styles.letter, n > 0 && styles.nextLetter]}>
                {!!part.date && <TextAsWritten style={[styles.draftText, { textAlign: 'right' }]} selectable>{part.date}</TextAsWritten>}
                {part.paragraphs.map((p, i) => (
                  <TextAsWritten key={i} style={[styles.draftText, isSubject(p) && { fontFamily: 'InterBold' }]} selectable>{p}</TextAsWritten>
                ))}
              </View>
            ))}
          </View>
          {suggestedSections.length > 0 && (
            <Text style={styles.letterNote}>The BNS sections named above are suggestions only. They are indicative and have not been separately verified. The investigating officer decides the final sections.</Text>
          )}
        </View>

        {/* Action buttons */}
        <View style={styles.actions}>
          {/* v3.3: PDF download */}
          <Pressable testID="fir-result-export-pdf" style={(s) => [styles.actionBtn, styles.actionBtnPdf, focusRingStyle(s)]} onPress={handleDownloadPdf} disabled={downloadingPdf} accessibilityRole="button" accessibilityLabel="Download PDF" accessibilityState={{ disabled: downloadingPdf, busy: downloadingPdf }}>
            {downloadingPdf
              ? <ActivityIndicator size="small" color="#fff" />
              : <Ionicons name="download-outline" size={20} color="#fff" />}
            <Text style={[styles.actionBtnText, { color: '#fff' }]}>Download PDF</Text>
          </Pressable>
          <Pressable testID="fir-result-copy" style={(s) => [styles.actionBtn, focusRingStyle(s)]} onPress={handleCopy} accessibilityRole="button" accessibilityLabel={copyDone ? 'Copied' : 'Copy text'}>
            <Ionicons name={copyDone ? 'checkmark-circle' : 'copy-outline'} size={20} color={NAVY} />
            <Text style={styles.actionBtnText}>{copyDone ? 'Copied!' : 'Copy Text'}</Text>
          </Pressable>
          <Pressable testID="fir-result-share" style={(s) => [styles.actionBtn, focusRingStyle(s)]} onPress={handleShare} disabled={sharing} accessibilityRole="button" accessibilityLabel="Share" accessibilityState={{ disabled: sharing, busy: sharing }}>
            {sharing
              ? <ActivityIndicator size="small" color={NAVY} />
              : <Ionicons name="share-outline" size={20} color={NAVY} />}
            <Text style={styles.actionBtnText}>Share</Text>
          </Pressable>
          <Pressable testID="fir-result-export-text" style={(s) => [styles.actionBtn, focusRingStyle(s)]} onPress={handleExport} accessibilityRole="button" accessibilityLabel="Export as text file">
            <Ionicons name="download-outline" size={20} color={NAVY} />
            <Text style={styles.actionBtnText}>Export .txt</Text>
          </Pressable>
          {/* Print */}
          <Pressable testID="fir-result-print" style={(s) => [styles.actionBtn, styles.actionBtnPrint, focusRingStyle(s)]} onPress={handlePrint} accessibilityRole="button" accessibilityLabel="Print">
            <Ionicons name="print-outline" size={20} color="#fff" />
            <Text style={[styles.actionBtnText, { color: '#fff' }]}>Print</Text>
          </Pressable>
        </View>

        {/* The one other letter that fits this complaint, already filled in */}
        {extra && (
          <Pressable testID={`fir-result-extra-${extra.type}`} style={(s) => [styles.extraCard, focusRingStyle(s)]} onPress={() => { handOver(extra.type, extra.answers); router.push(`/drafts/${extra.type}` as any); }} accessibilityRole="button" accessibilityLabel={`You may also need this. ${extra.title}. Goes to ${extra.goesTo}. ${extra.why}`}>
            <Ionicons name="document-text-outline" size={22} color={NAVY} />
            <View style={{ flex: 1 }}>
              <Text style={styles.extraHint}>You may also need this</Text>
              <Text style={styles.extraTitle}>{extra.title}</Text>
              <Text style={styles.stepText}>Goes to: {extra.goesTo}.</Text>
              <Text style={styles.stepText}>{extra.why}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={NAVY} />
          </Pressable>
        )}

        {/* Next steps */}
        <View style={styles.stepsCard}>
          <Text style={styles.stepsTitle}>What to do next</Text>
          {[
            'Download the PDF, print it and sign it.',
            'Go to the nearest police station. It does not have to be the one for the area where it happened.',
            'Give it to the officer on duty. Carry your ID and the original proof, such as bills, photos or the phone they are on.',
            'Ask for a free copy of the FIR. Note the FIR number and the officer\'s name.',
            'For a smaller offence, the police may note your complaint without an FIR and ask you to go to the Magistrate. Ask them for the entry number.',
            ...(complaint && phoneStolen(complaint) ? ['Ask your mobile company to block the SIM and give you a new one. Then block the phone at ceir.sancharsaathi.gov.in with your police complaint and ID.'] : []),
            'If the station refuses to take your complaint, write to the Superintendent of Police.',
            'If the Superintendent does not act either, a Magistrate can order the police to act. That needs a sworn statement, so get free legal aid on 15100.',
          ].map((step, i) => (
            <View key={i} style={styles.stepRow}>
              <View style={styles.stepNum}><Text style={styles.stepNumText}>{i + 1}</Text></View>
              <Text style={styles.stepText}>{step}</Text>
            </View>
          ))}
          <Pressable testID="fir-result-sp-letter" style={(s) => [styles.actionBtn, { flex: 0, marginTop: 4 }, focusRingStyle(s)]} onPress={() => { handOver('sp_complaint', complaint ? spAnswers(complaint) : {}); router.push('/drafts/sp_complaint'); }} accessibilityRole="button" accessibilityLabel="Write to the Superintendent of Police">
            <Ionicons name="shield-outline" size={20} color={NAVY} />
            <Text style={styles.actionBtnText}>Police refused? Write to the SP</Text>
          </Pressable>
        </View>

        {/* Helplines */}
        <View style={styles.helplinesCard}>
          <Text style={styles.helplinesTitle}>Emergency Helplines (Free)</Text>
          <View style={styles.helplinesGrid}>
            {HELPLINES.map(h => (
              <View key={h.number} style={styles.helplineItem}>
                <Ionicons name={h.icon as any} size={16} color={NAVY} />
                <Text style={styles.helplineNum}>{h.number}</Text>
                <Text style={styles.helplineLabel}>{h.label}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Start new complaint */}
        <Pressable
          testID="fir-result-new-complaint"
          style={(s) => [styles.newComplaintBtn, focusRingStyle(s)]}
          onPress={() => router.replace('/fir-draft')}
          accessibilityRole="button"
          accessibilityLabel="Start new complaint"
        >
          <Ionicons name="add-circle-outline" size={20} color={NAVY} />
          <Text style={styles.newComplaintText}>Start New Complaint</Text>
        </Pressable>

      </ScrollView>

      {/* Issue 9: Section Drawer (no jump in result — user is already in the draft view) */}
      <FirSectionDrawer
        visible={showSectionDrawer}
        onClose={() => setShowSectionDrawer(false)}
        suggestedSections={suggestedSections}
        droppedSections={droppedSections}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: SURFACE },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  loadingText: { color: MUTED, fontFamily: 'Inter', fontSize: 13 },

  // Header
  header: {
    backgroundColor: NAVY, flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 16, paddingVertical: 12, gap: 12,
  },
  headerCenter: { flex: 1 },
  headerTitle: { fontSize: 14, fontFamily: 'InterBold', color: '#fff' },
  headerSub: { fontFamily: 'Inter', fontSize: 12, color: GOLD },
  backBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  sectionMenuBtn: { padding: 6, minWidth: UI_REVISION_V1 ? 44 : undefined, minHeight: UI_REVISION_V1 ? 44 : undefined, alignItems: 'center', justifyContent: 'center' },

  // Scroll
  scroll: { flex: 1 },
  scrollContent: { padding: 16, gap: 16, paddingBottom: 40 },

  // Disclaimer
  disclaimerCard: {
    flexDirection: 'row', gap: 10, backgroundColor: '#FFF0F0',
    borderRadius: 12, padding: 14, borderWidth: 1, borderColor: '#EFC7C7',
    alignItems: 'flex-start',
  },
  disclaimerText: { flex: 1, fontFamily: 'Inter', fontSize: 12, color: '#690F16', lineHeight: 17 },

  // Zero FIR
  zeroFirCard: {
    flexDirection: 'row', gap: 10, backgroundColor: '#EEF5FF',
    borderRadius: 12, padding: 14, borderWidth: 1, borderColor: '#D2E1FD',
    alignItems: 'flex-start',
  },
  zeroFirText: { flex: 1, fontFamily: 'Inter', fontSize: 12, color: NAVY, lineHeight: 17 },

  // Issue 9: Sections summary card
  sectionsSummaryCard: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: CREAM, borderRadius: 12, padding: 14,
    borderWidth: 1, borderColor: BORDER,
  },
  sectionsSummaryText: { flex: 1, fontSize: 12, color: NAVY, fontFamily: 'InterSemiBold'},

  // Draft
  draftCard: {
    backgroundColor: CREAM, borderRadius: 14, padding: 16,
    borderWidth: 1, borderColor: '#D6C9B0',
  },
  draftHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  draftTitle: { fontSize: 13, fontFamily: 'InterBold', color: NAVY },
  paper: { backgroundColor: '#fff', borderRadius: 8, padding: 18, borderWidth: 1, borderColor: BORDER },
  letter: { gap: 14 },
  nextLetter: { marginTop: 24, paddingTop: 24, borderTopWidth: 1, borderTopColor: BORDER },
  draftText: { fontSize: 14, color: '#1C1C1C', lineHeight: 22, fontFamily: 'Inter' },
  letterNote: { marginTop: 12, fontFamily: 'Inter', fontSize: 12, color: MUTED, lineHeight: 17 },

  // Actions
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actionBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 6, backgroundColor: CREAM, borderRadius: 10, paddingVertical: 12,
    borderWidth: 1.5, borderColor: BORDER, minWidth: 80, minHeight: UI_REVISION_V1 ? 48 : undefined,
  },
  actionBtnPdf: { backgroundColor: NAVY, borderColor: NAVY, flexBasis: '100%', flex: 0 },
  actionBtnPrint: { backgroundColor: '#087951', borderColor: '#087951', flexBasis: '100%', flex: 0 },
  actionBtnText: { fontSize: 12, color: NAVY, fontFamily: 'InterSemiBold'},

  extraCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: theme.colors.goldSoft,
    borderRadius: 14, padding: 16, borderWidth: 1, borderColor: GOLD,
  },
  extraHint: { fontFamily: 'InterSemiBold', fontSize: 11, color: MUTED },
  extraTitle: { fontFamily: 'InterBold', fontSize: 14, color: NAVY, marginVertical: 2 },

  // Steps
  stepsCard: {
    backgroundColor: SURFACE, borderRadius: 14, padding: 16,
    borderWidth: 1, borderColor: BORDER,
  },
  stepsTitle: { fontSize: 13, fontFamily: 'InterBold', color: NAVY, marginBottom: 12 },
  stepRow: { flexDirection: 'row', gap: 10, marginBottom: 10, alignItems: 'flex-start' },
  stepNum: {
    width: 24, height: 24, borderRadius: 12, backgroundColor: NAVY,
    alignItems: 'center', justifyContent: 'center',
  },
  stepNumText: { color: '#fff', fontSize: 12, fontFamily: 'InterBold'},
  stepText: { flex: 1, fontFamily: 'Inter', fontSize: 12, color: MUTED, lineHeight: 17 },

  // Helplines
  helplinesCard: {
    backgroundColor: NAVY, borderRadius: 14, padding: 16,
  },
  helplinesTitle: { fontSize: 13, fontFamily: 'InterBold', color: GOLD, marginBottom: 12 },
  helplinesGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  helplineItem: {
    backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 10, padding: 10,
    alignItems: 'center', minWidth: 80, gap: 4,
  },
  helplineNum: { fontSize: 14, fontFamily: 'InterExtraBold', color: '#fff' },
  helplineLabel: { fontFamily: 'Inter', fontSize: 11, color: 'rgba(255,255,255,0.7)', textAlign: 'center' },

  // New complaint
  newComplaintBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 8, borderRadius: 12, paddingVertical: 14,
    backgroundColor: CREAM, borderWidth: 1.5, borderColor: BORDER,
  },
  newComplaintText: { color: NAVY, fontSize: 13, fontFamily: 'InterSemiBold'},
});
