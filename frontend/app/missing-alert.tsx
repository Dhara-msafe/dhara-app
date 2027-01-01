/**
 * What a trusted person opens from the app alert or the email: who is missing,
 * and what to do if they see them. No account needed: the long secret in the
 * link is the pass. It is in ?k=, so it never reaches the screen statistics.
 * Route: /missing-alert?k=<key>
 */
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/src/auth';
import { openExternal } from '@/src/outbound';
import { theme } from '@/src/theme';
import { letterFileName } from '@/src/missing/letter';
import { makePoster } from '@/src/missing/poster';
import { makePosterFile, sharePoster, type PosterFile } from '@/src/missing/posterFile';
import { readShared, readyToSay, sayIn, sharedPhotoUrl, type SharedAlert } from '@/src/missing/share';
import { pictureData } from '@/src/missing/support';
import { Body, Btn, CallBtn, Card, H1, H2, Notice, Page, ui } from '@/src/missing/ui';
import { langOf, sayer } from '@/src/missing/words';

export default function MissingAlertScreen() {
  const router = useRouter();
  const { k } = useLocalSearchParams<{ k?: string }>();
  const key = typeof k === 'string' ? k : '';
  const { language } = useAuth();
  const [alert, setAlert] = useState<SharedAlert | null>(null);
  const [problem, setProblem] = useState<'' | 'gone' | 'offline'>('');
  const [file, setFile] = useState<PosterFile | null>(null);
  const [posterError, setPosterError] = useState(false);
  const [saved, setSaved] = useState(false);
  const first = (alert?.name ?? '').split(/\s+/)[0];
  const say = sayer(langOf(language.code), first);

  const load = useCallback(() => {
    setProblem('');
    if (!key) { setProblem('gone'); return; }
    readShared(key).then(setAlert, (e) => setProblem(e?.status === 404 ? 'gone' : 'offline'));
  }, [key]);
  useEffect(load, [load]);

  const poster = alert?.open ? alert.poster : null;
  const fileName = letterFileName('Missing_poster', alert?.name);
  const makeFile = useCallback(async () => {
    if (!alert?.open || !alert.poster) return;
    setPosterError(false);
    try {
      // The language the family made it in.
      await readyToSay(alert.poster.lang);
      const photo = alert.has_photo ? await pictureData(sharedPhotoUrl(key)) : undefined;
      setFile(await makePosterFile(makePoster(alert, alert.poster, sayIn(alert.poster.lang, ''), photo), fileName));
    } catch { setPosterError(true); }
  }, [alert, key, fileName]);
  useEffect(() => { void makeFile(); }, [makeFile]);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const phone = alert?.open ? alert.contact_phone : '';
  return (
    <Page testID="missing-alert-screen" title={say('Missing person')} onBack={back} backTestID="missing-alert-back">
      {!alert && !problem && <ActivityIndicator testID="missing-alert-loading" size="large" color={theme.colors.navy} />}
      {problem === 'gone' && <Notice testID="missing-alert-gone">{say('This alert is no longer open.')}</Notice>}
      {problem === 'offline' && <><Notice testID="missing-alert-offline">{say('This page could not be loaded. Check your internet and try again.')}</Notice><Btn testID="missing-alert-again" label={say('Try again')} onPress={load} /></>}
      {alert && !alert.open && (
        <Card testID="missing-alert-closed">
          {alert.found ? <>
            <Ionicons name="heart-circle" size={48} color={theme.colors.success} />
            <H1>{say('{full} is found', { full: alert.name })}</H1>
            <Body>{say('You do not need to look any more. Thank you for your help.')}</Body>
            {alert.poster && <Body>{say('Take down any posters and shared posts')}</Body>}
          </> : <H2>{say('This alert is no longer open.')}</H2>}
        </Card>
      )}
      {alert?.open && <>
        <View><H1>{say('{full} is missing', { full: alert.name })}</H1><Body>{say('{who} is asking for your help.', { who: alert.owner_name })}</Body></View>
        {alert.has_photo && <Image testID="missing-alert-photo" source={{ uri: sharedPhotoUrl(key) }} style={s.photo} resizeMode="contain" accessibilityLabel={alert.name} />}
        <Card>
          {([['Age', alert.age], ['Last seen', alert.last_seen], ['Wearing', alert.wearing]] as const).filter(([, v]) => !!v).map(([label, value]) => (
            <View key={label}><Text style={ui.answerLabel}>{say(label)}</Text><Text style={ui.answerValue}>{value}</Text></View>
          ))}
        </Card>
        <H2>{say('If you see {first}, call 112 first.', { first })}</H2>
        <View style={ui.row}><CallBtn number="112" label={say('Police and emergency')} red /></View>
        {!!phone && <Btn testID="missing-alert-call" icon="call" label={say('Call {who}', { who: alert.owner_name })} onPress={() => { openExternal(`tel:${phone.replace(/[^+\d]/g, '')}`).catch(() => {}); }} />}
        {poster && <>
          <Btn testID="missing-alert-poster" kind="light" icon="share-social-outline" label={say('Share the PDF')} disabled={!file} busy={!file && !posterError}
            onPress={() => { if (file) sharePoster(file, fileName).then((how) => setSaved(how === 'saved'), () => setPosterError(true)); }} />
          {saved && <Notice testID="missing-alert-saved">{say('The PDF is saved on this device. You can send it to anyone.')}</Notice>}
          {posterError && <><Notice testID="missing-alert-poster-error">{say('The poster could not be made. Please try again.')}</Notice><Btn testID="missing-alert-poster-again" kind="light" label={say('Try again')} onPress={makeFile} /></>}
        </>}
        {!poster && <Body>{say('Please do not post this online. Show it only to people who can help.')}</Body>}
      </>}
    </Page>
  );
}

const s = StyleSheet.create({
  photo: { width: '100%', height: 300, borderRadius: 16, backgroundColor: theme.colors.surface },
});
