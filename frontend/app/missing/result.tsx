/**
 * Missing Person: the letter is ready.
 *
 * DATA POLICY: the letter is built on this device. Only photos the person
 * agreed to store are read back from private storage to print with it.
 * Route: /missing/result
 */
import { useAccountCopy } from '@/src/restore/useAccountCopy';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { DRAFT_LINE } from '@/src/draftNote';
import { saveHtmlAsPdf } from '@/src/letterPdf';
import { complaintHtml, letterFileName } from '@/src/missing/letter';
import { LetterView } from '@/src/missing/LetterView';
import { DraftBadge } from '@/src/ui/DraftBadge';
import { letterPhotos, mapUrl } from '@/src/missing/support';
import { Body, Btn, Card, Gate, H1, H2, LinkRow, Notice, Page, Steps, ui } from '@/src/missing/ui';
import { useMissing } from '@/src/missing/useMissing';

export default function MissingResultScreen() {
  const copy = useAccountCopy();
  const router = useRouter();
  const { userId, token, lang, answers, support, say, loading } = useMissing();
  const [busy, setBusy] = useState<'save' | 'read' | null>(null);
  const [html, setHtml] = useState('');
  const [error, setError] = useState('');
  const [withoutPhotos, setWithoutPhotos] = useState(false);

  async function build(skipPhotos = false): Promise<string> {
    if (!userId || !token) throw new Error('Please sign in to view your complaint.');
    if (!userId || !token || !answers.missing_name) throw new Error('Please fill who, when and where first.');
    let photos: string[] = [];
    if (!skipPhotos) {
      try { photos = await letterPhotos(support, token); } catch (e) { setWithoutPhotos(true); throw e; }
    }
    return complaintHtml({ answers, lang, say, photos, location: support?.location, locationUrl: support?.location && mapUrl(support.location) });
  }
  async function run(kind: 'save' | 'read', skipPhotos = false) {
    if (kind === 'read' && html) { setHtml(''); return; }
    setBusy(kind); setError(''); setWithoutPhotos(false);
    try {
      const letter = await build(skipPhotos);
      if (kind === 'read') setHtml(letter);
      else await saveHtmlAsPdf(letter, letterFileName('Missing_person_complaint', answers.missing_name));
    } catch (e: any) { setError(e?.message || 'The letter could not be made. Please try again.'); }
    finally { setBusy(null); }
  }

  const back = () => (router.canGoBack() ? router.back() : router.replace('/missing'));
  return (
    <Page testID="missing-result-screen" title={say('Your complaint draft')} onBack={back} backTestID="missing-result-back">
      <Gate loading={loading} signedIn={!!token} say={say}>
        {!answers.missing_name || !answers.declaration ? (
          <Card>
            <H2>{say('Please check your answers first')}</H2>
            <Btn testID="missing-result-check" label={say('Check my answers')} onPress={() => router.replace('/missing/check')} />
          </Card>
        ) : <>
          <View style={s.done}><Ionicons name="checkmark-circle" size={36} color={theme.colors.success} /><View style={ui.flex}><H1 testID="missing-result-title">{say('Your complaint draft is ready')}</H1></View></View>
          <Btn testID="missing-save-pdf" icon="download-outline" label={say('Save as PDF or print')} busy={busy === 'save'} disabled={!!busy} onPress={() => run('save')} />
          <View style={ui.row}>
            <Btn testID="missing-read" kind="light" icon={html ? 'eye-off-outline' : 'eye-outline'} label={say(html ? 'Hide it' : 'Read it')} busy={busy === 'read'} disabled={!!busy} onPress={() => run('read')} grow />
            <Btn testID="missing-edit" kind="light" icon="create-outline" label={say('Change')} onPress={() => router.push('/missing/check')} grow />
          </View>
          {!!error && <Notice testID="missing-pdf-error">{say(error)}</Notice>}
          {withoutPhotos && <Btn testID="missing-save-no-photos" kind="light" label={say('Make it without photos')} onPress={() => run('save', true)} />}
          {!!html && <DraftBadge text={say(DRAFT_LINE)} />}
          {!!html && <LetterView html={html} title={say('Your complaint draft')} />}
          <Card>
            <H2>{say('What to do now')}</H2>
            <Steps items={[
              say('Print two copies and sign both. If you cannot print, show it on your phone and write it by hand.'),
              say('Go to the police station now. Do not wait 24 hours.'),
              say('Carry a photo, your ID and the papers you ticked.'),
              say('Ask for a free copy of the FIR and note its number.'),
            ]} />
            <Text style={s.not}>{say('This is a draft, not a government document. It has not been sent to the police. Check it, sign it and hand it in yourself.')}</Text>
          </Card>
          <LinkRow testID="missing-result-circle" icon="people-outline" title={say('Tell my circle')} sub={say('Ask people you trust to look for {name}')} onPress={() => router.push('/missing/circle')} />
          <LinkRow testID="missing-gave" icon="checkmark-done-outline" title={say('The police took it')} sub={say('Save the FIR number and follow up')} onPress={() => router.push('/missing/follow-up')} />
          <LinkRow testID="missing-refused" icon="alert-circle-outline" title={say('The police refused')} sub={say('What you can do next')} onPress={() => router.push('/missing/refused')} />
          <LinkRow testID="missing-result-rights" icon="call-outline" title={say('Your rights and who to call')} onPress={() => router.push('/missing/rights')} />
          <LinkRow testID="missing-result-found" icon="heart-outline" title={say('{name} is found')} onPress={() => router.push('/missing/found')} />
          {copy.on && <Body>A locked copy is in your account.</Body>}
          <Body>{copy.on ? say('Photos are stored privately, only with your agreement.') : say('Answers stay on this device. Photos are stored privately, only with your agreement.')}</Body>
        </>}
      </Gate>
    </Page>
  );
}
const s = StyleSheet.create({
  done: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  not: { color: theme.colors.ink, fontFamily: 'InterSemiBold', fontSize: 14, lineHeight: 20 },
});
