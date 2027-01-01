/** Missing Person: the person is found. Last steps, then delete the report. */
import { useAccountCopy } from '@/src/restore/useAccountCopy';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { closeShare, readShare, type ShareState } from '@/src/missing/share';
import { closeReport } from '@/src/missing/support';
import { Body, Btn, CallBtn, Card, Gate, H1, H2, Notice, Page, Tick, ui } from '@/src/missing/ui';
import { useMissing } from '@/src/missing/useMissing';

export default function MissingFoundScreen() {
  const copy = useAccountCopy();
  const router = useRouter();
  const { say, support, token, userId, loading } = useMissing();
  const [told, setTold] = useState(false);
  const [posts, setPosts] = useState(false);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [share, setShare] = useState<ShareState | null>(null);
  const [telling, setTelling] = useState(false);
  const [tellError, setTellError] = useState(false);
  const draftId = support?.draftId;
  useEffect(() => {
    if (token && draftId) readShare(token, draftId).then(setShare, () => {});
  }, [token, draftId]);
  const waiting = (share?.people ?? []).filter((p) => p.told_at && !p.found_told);
  const tell = async () => {
    if (!token || !draftId) return;
    setTelling(true); setTellError(false);
    try {
      const after = await closeShare(token, draftId, true);
      setShare(after);
      if (after?.people.some((p) => p.told_at && !p.found_told)) setTellError(true);
    } catch { setTellError(true); }
    finally { setTelling(false); }
  };
  const close = async () => {
    if (!userId || !token) return;
    if (!sure) { setSure(true); return; }
    setBusy(true); setError(false);
    try { await closeReport(userId, token); router.replace('/missing'); }
    catch { setError(true); setBusy(false); }
  };
  return (
    <Page testID="missing-found-screen" title={say('Missing person')} onBack={() => (router.canGoBack() ? router.back() : router.replace('/missing'))} backTestID="missing-found-back">
      <Gate loading={loading} signedIn={!!token} say={say}>
        <View><Ionicons name="heart-circle" size={56} color={theme.colors.success} /><H1>{say('{name} is found')}</H1><Body>{say('We are glad. Please finish these steps.')}</Body></View>
        <Card>
          <Tick testID="missing-found-police" on={told} onPress={() => setTold((v) => !v)} label={say('Tell the police station, so they can close the search')} />
          <Tick testID="missing-found-posts" on={posts} onPress={() => setPosts((v) => !v)} label={say('Take down any posters and shared posts')} />
        </Card>
        {!!share?.people.length && (
          <Card testID="missing-found-circle">
            {waiting.length ? <>
              <Body>{say('They hear that {name} is found, and no longer see the photo and details.')}</Body>
              <Btn testID="missing-tell-found" icon="people" label={say('Tell them {name} is found')} onPress={tell} busy={telling} />
            </> : <Body testID="missing-found-told">{say('They have been told that {name} is found.')}</Body>}
            {tellError && <Notice testID="missing-tell-error">{say('Not everyone could be told. Please try again or call them.')}</Notice>}
          </Card>
        )}
        <Card>
          <H2>{say('Does {name} need help?')}</H2>
          <Body>{say('If they were hurt, taken or threatened, tell the police. Do not post about it.')}</Body>
          <View style={ui.wrapRow}><CallBtn number="1098" label={say('Childline')} /><CallBtn number="15100" label={say('Free legal help (NALSA)')} /></View>
        </Card>
        <Card>
          <H2>{say('Close this report')}</H2>
          {copy.on && <Body>It is removed from this phone and from your account.</Body>}
          <Body>{say('This deletes the answers, FIR number and notes from this device and removes the photos from the app. Save the PDF first if you want to keep it.')}</Body>
          {sure && <Notice testID="missing-close-sure">{say('This cannot be undone. Tap again to delete.')}</Notice>}
          {error && <Notice testID="missing-close-error">{say('The report could not be closed. Check your internet and try again.')}</Notice>}
          <Btn testID="missing-close" kind={sure ? 'red' : 'green'} label={say(sure ? 'Yes, delete and close' : 'Close this report')} onPress={close} busy={busy} />
        </Card>
        <Body>{say('If {name} is an adult, ask them before you tell others where they are.')}</Body>
      </Gate>
    </Page>
  );
}
