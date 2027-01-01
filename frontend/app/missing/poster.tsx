/**
 * Missing Person: the poster, to print, share as a PDF or send to the circle.
 *
 * Opens after the FIR number is saved, and only for an adult: Section 74 of the
 * Juvenile Justice Act protects a child's name and picture.
 * DATA POLICY: made on this device. Never on it: home address, illness, school.
 * Route: /missing/poster
 */
import { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { letterFileName } from '@/src/missing/letter';
import { LetterView } from '@/src/missing/LetterView';
import { makePoster, posterFields, posterState } from '@/src/missing/poster';
import { makePosterFile, printPoster, sharePoster, type PosterFile } from '@/src/missing/posterFile';
import { readyToSay, sayIn, shareDetails } from '@/src/missing/share';
import { letterPhotos } from '@/src/missing/support';
import { Body, Btn, CallBtn, Card, Gate, H2, LinkRow, Notice, Page, Tick, ui } from '@/src/missing/ui';
import { useMissing } from '@/src/missing/useMissing';
import { ActivityIndicator, View } from 'react-native';

export default function MissingPosterScreen() {
  const router = useRouter();
  const { token, voiceLang, answers, support, say, loading } = useMissing();
  const [phone, setPhone] = useState(false);
  const [file, setFile] = useState<PosterFile | null>(null);
  const [busy, setBusy] = useState<'share' | 'print' | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const state = loading ? null : posterState(answers, support?.followUp);
  const fileName = letterFileName('Missing_poster', answers.missing_name);

  // Made before the button is tapped: a browser opens its share menu only right after a tap.
  useEffect(() => {
    if (state !== 'ready' || !token || !support) return;
    let active = true;
    setFile(null); setError('');
    (async () => {
      await readyToSay(voiceLang);
      const words = sayIn(voiceLang, '');
      const [photo] = await letterPhotos(support, token, 1);
      const made = await makePosterFile(makePoster(shareDetails(answers, words), posterFields(answers, support, words, voiceLang, phone), words, photo), fileName);
      if (active) setFile(made);
    })().catch((e) => { if (active) setError(e?.message || 'The poster could not be made. Please try again.'); });
    return () => { active = false; };
  }, [state, token, support, voiceLang, answers, phone, fileName]);

  const run = async (kind: 'share' | 'print') => {
    if (!file) return;
    setBusy(kind); setError(''); setSaved(false);
    try {
      if (kind === 'print') await printPoster(file);
      else setSaved((await sharePoster(file, fileName)) === 'saved');
    } catch (e: any) { setError(e?.message || 'The poster could not be made. Please try again.'); }
    finally { setBusy(null); }
  };
  const back = () => (router.canGoBack() ? router.back() : router.replace('/missing'));
  return (
    <Page testID="missing-poster-screen" title={say('Missing poster')} onBack={back} backTestID="missing-poster-back">
      <Gate loading={loading} signedIn={!!token} say={say}>
        {state === 'child' && <>
          <Card testID="missing-poster-child">
            <H2>{say('A poster can be made only for an adult')}</H2>
            <Body>{say("The law protects a child's name and photo. Ask the police or Childline before you show them in public.")}</Body>
            <View style={ui.wrapRow}><CallBtn number="1098" label={say('Childline')} /><CallBtn number="112" label={say('Police and emergency')} red /></View>
          </Card>
          <LinkRow testID="missing-poster-to-circle" icon="people-outline" title={say('Tell my circle')} sub={say('Ask people you trust to look for {name}')} onPress={() => router.push('/missing/circle')} />
        </>}
        {state === 'no-fir' && (
          <Card testID="missing-poster-no-fir">
            <H2>{say('Save the FIR number')}</H2>
            <Body>{say('It is on your free copy of the FIR. You need it every time you call the police.')}</Body>
            <Btn testID="missing-poster-fir" label={say('Save the FIR number')} onPress={() => router.push('/missing/follow-up')} />
          </Card>
        )}
        {state === 'ready' && <>
          {file ? <LetterView html={file.html} title={say('Missing poster')} /> : !error && <ActivityIndicator testID="missing-poster-making" size="large" />}
          {!!error && <Notice testID="missing-poster-error">{say(error)}</Notice>}
          {!support?.photosAttached && <LinkRow testID="missing-poster-photo" icon="camera-outline" title={say('Add a photo')} onPress={() => router.push('/missing/attachments')} />}
          {!!answers.reporter_mobile && <Card><Tick testID="missing-poster-phone" label={say('Show my mobile number on the poster')} on={phone} onPress={() => setPhone((v) => !v)} /></Card>}
          <Btn testID="missing-poster-share" icon="share-social-outline" label={say('Share the PDF')} onPress={() => run('share')} busy={busy === 'share'} disabled={!file || !!busy} />
          {saved && <Notice testID="missing-poster-saved">{say('The PDF is saved on this device. You can send it to anyone.')}</Notice>}
          <View style={ui.row}>
            <Btn testID="missing-poster-print" kind="light" icon="print-outline" label={say('Print')} onPress={() => run('print')} busy={busy === 'print'} disabled={!file || !!busy} grow />
            <Btn testID="missing-poster-circle" kind="light" icon="people-outline" label={say('Send to my circle')} onPress={() => router.push(`/missing/circle?poster=1${phone ? '&phone=1' : ''}`)} grow />
          </View>
          <Body>{say('Anyone who gets the poster can pass it on. Home address and illness are not on it. Take it down when {name} is found.')}</Body>
        </>}
      </Gate>
    </Page>
  );
}
