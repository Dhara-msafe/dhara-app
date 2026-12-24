/**
 * Missing Person — Result Screen
 * Reads answers from AsyncStorage (device only), generates PDF on-device,
 * and shows the shareable Rights Card.
 *
 * DATA POLICY: PDF generated on-device via expo-print. No answers sent to server.
 *
 * Route: /missing/result
 */
import { useState, useCallback } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet, Platform, ActivityIndicator, Alert } from 'react-native';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { useRouter, useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from '@/src/auth';
import { Ionicons } from '@expo/vector-icons';
import { HowToSend } from '@/src/ui/HowToSend';
import { theme } from '@/src/theme';
import { answersKey, clearSupport, loadSupport, mapUrl, MissingPhoto, MissingSupport, photoForPdf, photoRequest } from '@/src/missing/support';
import rightsData    from '@/src/content/missing_rights.json';
import { missingLetterHtml } from '@/src/missing/letter';
import { pdfFileName } from '@/src/letterHtml';
import { saveHtmlAsPdf } from '@/src/letterPdf';
import { indiaEntity } from '@/src/operatorIdentity';
import { UI_REVISION_V1 } from '@/src/designRevision';
import { focusRingStyle } from '@/src/a11yFocus';

import { openExternal } from '@/src/outbound';
type Lang = 'en' | 'hi' | 'mr';

const NAVY = theme.colors.primary;
const GOLD = theme.colors.gold;
const RED = theme.colors.error;
const BG = theme.colors.background;

function t(obj: Record<string, string> | undefined, lang: Lang): string {
  if (!obj) return '';
  return obj[lang] || obj['en'] || '';
}

const NEXT_STEPS: Record<Lang, string[]> = {
  en: [
    'Save the PDF, print it and sign it.',
    'Take it to the nearest police station now. You do not have to wait 24 hours.',
    'Carry a recent photo of the person and your own ID, if you have them.',
    'Ask for a free copy of the FIR and note the FIR number.',
    'If the station does not register it, write to the Superintendent of Police.',
  ],
  hi: [
    'PDF सहेजें, प्रिंट करें और उस पर हस्ताक्षर करें।',
    'इसे अभी नज़दीकी पुलिस थाने ले जाएँ। 24 घंटे इंतज़ार करने की ज़रूरत नहीं है।',
    'अगर हो तो लापता व्यक्ति की हाल की फोटो और अपना पहचान पत्र साथ रखें।',
    'FIR की मुफ्त प्रति माँगें और FIR नंबर लिख लें।',
    'अगर थाना इसे दर्ज न करे, तो पुलिस अधीक्षक (SP) को लिखें।',
  ],
  mr: [
    'PDF जतन करा, प्रिंट करा आणि त्यावर सही करा.',
    'तो आत्ताच जवळच्या पोलीस ठाण्यात घेऊन जा. 24 तास थांबण्याची गरज नाही.',
    'असल्यास बेपत्ता व्यक्तीचा अलीकडचा फोटो आणि तुमचे ओळखपत्र सोबत ठेवा.',
    'FIR ची मोफत प्रत मागा आणि FIR क्रमांक लिहून ठेवा.',
    'ठाण्याने नोंद केली नाही, तर पोलीस अधीक्षकांना (SP) लिहा.',
  ],
};

// ── Rights Card Component ─────────────────────────────────────────────────────
function RightsCard({ lang, onShare }: { lang: Lang; onShare: () => void }) {
  const card = rightsData.card;

  const makeCall = (number: string) => {
    openExternal(`tel:${number}`).catch(() => {});
  };

  return (
    <View style={rc.card}>
      <Text style={rc.title}>{t(card.title, lang)}</Text>

      {/* Emergency chips */}
      <View style={rc.chips}>
        {card.emergency_numbers.map(en => (
          <Pressable
            key={en.number}
            style={(s) => [rc.chip, focusRingStyle(s)]}
            onPress={() => makeCall(en.number)}
            accessibilityRole="button"
            accessibilityLabel={`Call ${en.number}, ${t(en.label, lang)}`}
          >
            <Text style={rc.chipNum}>{en.number}</Text>
            <Text style={rc.chipLabel}>{t(en.label, lang)}</Text>
          </Pressable>
        ))}
      </View>

      {/* Rights panels */}
      {card.rights.map(right => (
        <View key={right.id} style={rc.panel}>
          <Text style={rc.panelHeading}>{t(right.heading, lang)}</Text>
          <Text style={rc.panelBody}>{t(right.body, lang)}</Text>
        </View>
      ))}

      {/* Footer */}
      <Text style={rc.footer}>{t(card.footer_note, lang)}</Text>

      {/* Share button */}
      <Pressable
        style={(s) => [rc.shareBtn, focusRingStyle(s)]}
        onPress={onShare}
        accessibilityRole="button"
        accessibilityLabel="Share rights card as image"
      >
        <Text style={rc.shareBtnText}>
          {lang === 'hi' ? 'छवि के रूप में शेयर करें' : lang === 'mr' ? 'प्रतिमा म्हणून शेअर करा' : 'Share as Image'}
        </Text>
      </Pressable>
    </View>
  );
}

// ── Main Result Screen ────────────────────────────────────────────────────────
export default function MissingResultScreen() {
  const { language: rawLang, user, token } = useAuth();
  const userId = user?.id;
  const lang: Lang = (['en', 'hi', 'mr'].includes(rawLang.code) ? rawLang.code : 'en') as Lang;
  const router = useRouter();

  const [answers,   setAnswers]   = useState<Record<string, string>>({});
  const [loading,   setLoading]   = useState(true);
  const [genError,  setGenError]  = useState('');
  const [generating, setGenerating] = useState(false);
  const [support, setSupport] = useState<MissingSupport | null>(null);
  const [photos, setPhotos] = useState<MissingPhoto[]>([]);

  // Load answers from device storage
  useFocusEffect(useCallback(() => {
    let active = true;
    setLoading(true); setGenError('');
    (async () => {
      if (!userId || !token) throw new Error('Please sign in to view your complaint.');
      const raw = await AsyncStorage.getItem(answersKey(userId));
      const stored = await loadSupport(userId);
      const files = stored.photosAttached ? await (await photoRequest(stored.draftId, token)).json() : [];
      if (active) { setAnswers(raw ? JSON.parse(raw) : {}); setSupport(stored); setPhotos(files); }
    })().catch(e => { if (active) setGenError(e.message || 'Could not load your complaint.'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId, token]));

  const missingName = answers['missing_name'] || 'Unknown';
  const filename = pdfFileName(`Missing person ${missingName}`);

  // ── Generate PDF on-device ──────────────────────────────────────────────
  const generatePdf = useCallback(async () => {
    setGenerating(true);
    setGenError('');
    try {
      if (!userId || !token || !answers.missing_name) throw new Error('Complete the interview before generating your complaint.');
      const current = await loadSupport(userId);
      const files: MissingPhoto[] = current.photosAttached ? await (await photoRequest(current.draftId, token)).json() : [];
      const images = await Promise.all(files.map(photo => photoForPdf(current.draftId, photo, token)));
      const html = missingLetterHtml({
        answers, lang, photos: images, company: indiaEntity,
        location: current.location, locationUrl: current.location && mapUrl(current.location),
      });
      await saveHtmlAsPdf(html, filename);
    } catch (err: any) {
      setGenError(err?.message || 'PDF generation failed');
    } finally {
      setGenerating(false);
    }
  }, [answers, lang, filename, userId, token]);

  // ── Share Rights Card as image ─────────────────────────────────────────
  const shareRightsCard = async () => {
    // Build rights card HTML and open as printable/shareable page
    const card = rightsData.card;
    const rightsHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"/>
<style>
  body { font-family: Arial, sans-serif; background:#082B4F; color:#fff; padding:24px; }
  h1   { font-size:22px; color:#E8B956; margin-bottom:16px; }
  .chip{ display:inline-block; background:#C73236; color:#fff; padding:10px 16px;
         border-radius:12px; margin:4px; font-size:18px; font-weight:bold; }
  .panel { background:rgba(255,255,255,0.1); border-radius:10px; padding:14px; margin:8px 0; }
  .phead { font-size:14px; font-weight:700; color:#E8B956; margin-bottom:6px; }
  .pbody { font-size:13px; line-height:1.6; }
  .footer{ font-size:11px; color:rgba(255,255,255,0.6); margin-top:16px; }
</style></head><body>
<h1>${t(card.title, lang)}</h1>
${card.emergency_numbers.map(e => `<span class="chip">${e.number} · ${t(e.label, lang)}</span>`).join('')}
${card.rights.map(r => `<div class="panel"><div class="phead">${t(r.heading, lang)}</div><div class="pbody">${t(r.body, lang)}</div></div>`).join('')}
<div class="footer">${t(card.footer_note, lang)}</div>
</body></html>`;

    if (Platform.OS === 'web') {
      const blob = new Blob([rightsHtml], { type: 'text/html' });
      window.open(URL.createObjectURL(blob), '_blank');
    } else {
      try {
        const Print = await import('expo-print');
        const Sharing = await import('expo-sharing');
        const { uri } = await Print.printToFileAsync({ html: rightsHtml, base64: false });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Rights Card' });
        }
      } catch {
        Alert.alert('Share', 'Rights card share failed');
      }
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={s.safe} edges={[]}>
        <View style={s.centred}>
          <ActivityIndicator size="large" color={NAVY} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView testID="missing-result-screen" style={s.safe} edges={['bottom']}>
      <ScrollView contentContainerStyle={s.scroll}>
        {/* Header */}
        <Pressable
          testID="missing-result-back"
          onPress={() => router.back()}
          style={(st) => [s.backBtn, focusRingStyle(st)]}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={24} color={NAVY} />
        </Pressable>

        <View style={s.banner}>
          <Text style={s.bannerEmoji}>📋</Text>
          <Text testID="missing-result-title" style={s.bannerTitle}>
            {lang === 'hi' ? 'मसौदा तैयार' : lang === 'mr' ? 'मसुदा तयार' : 'Draft Ready'}
          </Text>
          <Text style={s.bannerSub}>
            {lang === 'hi'
              ? 'आपकी शिकायत का मसौदा तैयार है। इसे पुलिस थाने पर जमा करें।'
              : lang === 'mr'
              ? 'तुमच्या तक्रारीचा मसुदा तयार आहे. पोलीस ठाण्यात सादर करा.'
              : 'Your complaint draft is ready. Submit it at the police station.'}
          </Text>
        </View>
        <View style={s.attachments}>
          <Text testID="missing-result-attachments" style={s.attachmentText}>{photos.length} photo{photos.length === 1 ? '' : 's'} attached{support?.location ? ' · Last-seen GPS confirmed' : ' · No GPS added'}</Text>
          {support?.location && <Text testID="missing-result-coordinates" style={s.attachmentText}>{support.location.latitude.toFixed(6)}, {support.location.longitude.toFixed(6)}</Text>}
          <Pressable
            testID="missing-result-edit-attachments"
            style={(st) => [s.attachmentBtn, focusRingStyle(st)]}
            onPress={() => router.push('/missing/attachments')}
            accessibilityRole="button"
            accessibilityLabel="Add or edit photos and location"
          >
            <Ionicons name="attach" size={20} color={NAVY} /><Text style={s.attachmentText}>Add / edit photos & location</Text>
          </Pressable>
        </View>

        {/* PDF generation */}
        {!generating && (
          <Pressable
            testID="missing-generate-pdf"
            style={(st) => [s.primaryBtn, focusRingStyle(st)]}
            onPress={generatePdf}
            accessibilityRole="button"
            accessibilityLabel="Save the complaint as a PDF or print it"
          >
            <Text style={s.primaryBtnText}>
              {lang === 'hi' ? 'PDF सहेजें या प्रिंट करें' : lang === 'mr' ? 'PDF जतन करा किंवा प्रिंट करा' : 'Save as PDF or print'}
            </Text>
          </Pressable>
        )}

        {generating && (
          <View style={s.generatingRow}>
            <ActivityIndicator size="small" color={NAVY} />
            <Text style={s.generatingText}>
              {lang === 'hi' ? 'PDF तैयार हो रहा है...' : lang === 'mr' ? 'PDF तयार होत आहे...' : 'Generating PDF…'}
            </Text>
          </View>
        )}

        {genError ? (
          <View style={s.errorCard}>
            <Text testID="missing-pdf-error" accessibilityRole="alert" style={s.errorText}>{genError}</Text>
          </View>
        ) : null}

        <HowToSend
          title={lang === 'hi' ? 'अब क्या करें' : lang === 'mr' ? 'आता काय करावे' : 'What to do next'}
          steps={NEXT_STEPS[lang]}
        />

        {/* Device-only notice */}
        <View style={s.privacyCard}>
          <Text testID="missing-result-privacy" style={s.privacyText}>
            {lang === 'hi'
              ? 'उत्तर और GPS इस डिवाइस पर रहते हैं। वैकल्पिक फोटो आपकी सहमति से निजी स्टोरेज में अपलोड होते हैं।'
              : lang === 'mr'
              ? 'उत्तरे आणि GPS या डिव्हाइसवर राहतात. पर्यायी फोटो तुमच्या संमतीने खाजगी स्टोरेजमध्ये अपलोड होतात.'
              : 'Answers and GPS remain on this device. Optional photos are uploaded privately with your agreement. The PDF includes your attached photos and confirmed location.'}
          </Text>
        </View>

        {/* Rights Card */}
        <Text style={s.rightsTitle}>
          {lang === 'hi' ? '— आपके अधिकार —' : lang === 'mr' ? '— तुमचे अधिकार —' : '— Your Rights —'}
        </Text>

        <RightsCard lang={lang} onShare={shareRightsCard} />

        {/* Start over */}
        <Pressable
          testID="missing-start-new"
          style={(st) => [s.secondaryBtn, focusRingStyle(st)]}
          accessibilityRole="button"
          accessibilityLabel="Start new complaint"
          onPress={async () => {
            try {
              if (support && token) for (const photo of photos) await photoRequest(support.draftId, token, photo.file_id, { method: 'DELETE' });
              if (user) await clearSupport(user.id);
              router.replace('/missing');
            } catch { setGenError('Could not clear this draft. Please retry.'); }
          }}
        >
          <Text style={s.secondaryBtnText}>
            {lang === 'hi' ? '↺ नई शिकायत शुरू करें' : lang === 'mr' ? '↺ नवीन तक्रार सुरू करा' : '↺ Start New Complaint'}
          </Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  attachments: { backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.divider, padding: 14, borderRadius: 12, marginBottom: 20, gap: 8 },
  attachmentText: { fontFamily: 'Inter', fontSize: 13, color: NAVY, lineHeight: 18 },
  // NF-UI-REV-02 (Group C): 44px was below the 48px minimum touch target.
  attachmentBtn: { minHeight: UI_REVISION_V1 ? 48 : 44, flexDirection: 'row', gap: 8, alignItems: 'center' },
  safe:           { flex: 1, backgroundColor: BG },
  scroll:         { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 60 },
  centred:        { flex: 1, alignItems: 'center', justifyContent: 'center' },
  backBtn:        { marginBottom: 12, marginLeft: -12, height: 48, width: 48, alignItems: 'center', justifyContent: 'center' },
  backText:       { color: NAVY, fontSize: 13, fontFamily: 'InterSemiBold'},
  banner:         {
    backgroundColor: NAVY, borderRadius: 16, padding: 18, alignItems: 'center', marginBottom: 20,
  },
  bannerEmoji:    { fontSize: 28, marginBottom: 8 },
  bannerTitle:    { fontSize: 19, fontFamily: 'InterBold', color: '#FFF' },
  bannerSub:      { fontFamily: 'Inter', fontSize: 12, color: '#D2E1FD', marginTop: 8, textAlign: 'center', lineHeight: 17 },
  primaryBtn:     {
    backgroundColor: NAVY, borderRadius: 12, paddingVertical: 16,
    alignItems: 'center', marginBottom: 12,
  },
  primaryBtnText: { color: '#FFF', fontFamily: 'InterBold', fontSize: 14 },
  // NF-UI-REV-02: paddingVertical 14 (~46px tall) was just under the 48px
  // minimum touch target.
  secondaryBtn:   {
    borderWidth: 1.5, borderColor: NAVY, borderRadius: 12, paddingVertical: UI_REVISION_V1 ? 16 : 14,
    alignItems: 'center', marginTop: 8,
  },
  secondaryBtnText: { color: NAVY, fontFamily: 'InterSemiBold', fontSize: 13 },
  generatingRow:  { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, marginBottom: 12 },
  generatingText: { color: NAVY, fontFamily: 'Inter', fontSize: 13 },
  errorCard:      { backgroundColor: '#FFF0F0', borderRadius: 10, padding: 12, marginBottom: 12 },
  errorText:      { color: RED, fontFamily: 'Inter', fontSize: 12 },
  privacyCard:    {
    backgroundColor: '#EEF5FF', borderRadius: 10, padding: 14, marginBottom: 18,
  },
  privacyText:    { fontFamily: 'Inter', fontSize: 12, color: '#334', lineHeight: 16 },
  rightsTitle:    {
    fontSize: 13, fontFamily: 'InterBold', color: NAVY, textAlign: 'center',
    marginBottom: 16, letterSpacing: 0.5,
  },
});

const rc = StyleSheet.create({
  card:          {
    backgroundColor: NAVY, borderRadius: 20, padding: 16, marginBottom: 20,
  },
  title:         { fontSize: 16, fontFamily: 'InterBold', color: GOLD, marginBottom: 16 },
  chips:         { flexDirection: 'row', gap: 10, marginBottom: 16, flexWrap: 'wrap' },
  chip:          {
    backgroundColor: RED, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12, flex: 1,
    alignItems: 'center',
  },
  chipNum:       { fontSize: 17, fontFamily: 'InterExtraBold', color: '#FFF' },
  // NF-UI-REV-02: white-80%-over-red measured ~4.6:1, right at the edge —
  // 88% gives a safer margin above the 4.5:1 minimum.
  chipLabel:     { fontFamily: 'Inter', fontSize: 12, color: UI_REVISION_V1 ? 'rgba(255,255,255,0.88)' : 'rgba(255,255,255,0.8)', marginTop: 4, textAlign: 'center' },
  panel:         {
    backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 12, padding: 14, marginBottom: 10,
  },
  panelHeading:  { fontSize: 12, fontFamily: 'InterBold', color: GOLD, marginBottom: 6 },
  panelBody:     { fontFamily: 'Inter', fontSize: 12, color: 'rgba(255,255,255,0.8)', lineHeight: 16 },
  // NF-UI-REV-02: white-50%-over-navy measured ~4.0:1, below the 4.5:1
  // minimum for this small disclaimer text — 68% clears it with margin.
  footer:        { fontFamily: 'Inter', fontSize: 12, color: UI_REVISION_V1 ? 'rgba(255,255,255,0.68)' : 'rgba(255,255,255,0.5)', marginTop: 12, lineHeight: 17 },
  // NF-UI-REV-02: paddingVertical 14 (~46px tall) was just under the 48px
  // minimum touch target.
  shareBtn:      {
    marginTop: 16, backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 12,
    paddingVertical: UI_REVISION_V1 ? 16 : 14, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)',
  },
  shareBtnText:  { color: '#FFF', fontFamily: 'InterSemiBold', fontSize: 13 },
});
