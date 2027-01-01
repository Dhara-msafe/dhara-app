/**
 * Missing Person: ask the trusted circle to help look.
 *
 * DATA POLICY: nothing leaves the phone until Send. Then the people ticked can
 * see the name, age, where and when last seen, clothes, the number to call and,
 * if ticked, the photo. It stops when the person is found (/missing/found).
 * Route: /missing/circle, or ?poster=1 to send the poster as well.
 */
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { MessageLanguageSheet, PersonLanguageRow } from '@/src/components/MessageLanguage';
import { startingMessageLanguage, type MessageLanguage } from '@/src/messageLanguage';
import { shareExternal } from '@/src/outbound';
import { formatDate, missingBasics } from '@/src/missing/model';
import { posterFields, posterState } from '@/src/missing/poster';
import { circleMessage, readShare, readyToSay, sayIn, sendToCircle, shareDetails, type ShareState } from '@/src/missing/share';
import { Body, Btn, Card, Gate, H2, LinkRow, Notice, Page, Tick, ui } from '@/src/missing/ui';
import { useMissing } from '@/src/missing/useMissing';
import { listInvitations, type InviteLink } from '@/src/trustedCircle/api';

const stamp = (iso: string) => {
  const d = new Date(iso);
  return `${formatDate(d)}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export default function MissingCircleScreen() {
  const router = useRouter();
  const { poster, phone } = useLocalSearchParams<{ poster?: string; phone?: string }>();
  const { user, token, voiceLang, answers, support, say, loading } = useMissing();
  const [people, setPeople] = useState<InviteLink[] | null>(null);
  const [share, setShare] = useState<ShareState | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [photo, setPhoto] = useState(true);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState(false);
  const draftId = support?.draftId;

  useFocusEffect(useCallback(() => {
    if (!token || !draftId) return;
    let active = true;
    Promise.all([listInvitations(token, 'sent'), readShare(token, draftId).catch(() => null)]).then(([all, state]) => {
      if (!active) return;
      setPeople(all.filter((p) => p.status === 'accepted')); setShare(state);
      setError('');
    }, () => { if (active) setError('This page could not be loaded. Check your internet and try again.'); });
    return () => { active = false; };
  }, [token, draftId]));

  const back = () => (router.canGoBack() ? router.back() : router.replace('/missing'));
  const ready = missingBasics(answers, !!support?.location).length === 0;
  const withPoster = poster === '1' && posterState(answers, support?.followUp) === 'ready';
  const owner = (user?.name ?? '').trim().split(/\s+/)[0] || (answers.reporter_name ?? '').trim().split(/\s+/)[0];
  const told = (id: string) => share?.status === 'open' ? share.people.find((p) => p.link_id === id && p.told_at) : undefined;
  const pick = (id: string) => { setSent(false); setPicked((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id])); };

  const send = async () => {
    if (!token || !support || !picked.length) return;
    setBusy(true); setError(''); setSent(false);
    try {
      const state = await sendToCircle(token, answers, say, {
        draftId: support.draftId, linkIds: picked, showPhoto: photo && !!support.photosAttached,
        poster: withPoster ? posterFields(answers, support, sayIn(voiceLang, ''), voiceLang, phone === '1') : undefined,
      });
      setShare(state); setPicked(state.missed ?? []);
      if (state.missed?.length) setError('Not everyone could be told. Please try again or call them.');
      else setSent(true);
    } catch (e: any) { setError(e?.message || 'It could not be sent. Check your internet and try again.'); }
    finally { setBusy(false); }
  };
  const shareText = async (code: MessageLanguage) => {
    setAsking(false);
    await readyToSay(code);
    const words = sayIn(code, '');
    await shareExternal({ message: circleMessage(shareDetails(answers, words), owner, words).join('\n') }).catch(() => {});
  };

  const words = sayIn(voiceLang, '');
  return (
    <Page testID="missing-circle-screen" title={say('Tell my circle')} onBack={back} backTestID="missing-circle-back"
      alert={<>
        {!!error && <Notice testID="missing-circle-error">{say(error)}</Notice>}
        {sent && <Notice testID="missing-circle-sent">{say('Sent. They can now see the message.')}</Notice>}
      </>}
      footer={token && ready ? <>
        <Btn testID="missing-circle-share" kind="light" label={say('Share another way')} onPress={() => setAsking(true)} disabled={busy} grow />
        {!!people?.length && <Btn testID="missing-circle-send" icon="send" label={say('Send')} onPress={send} busy={busy} disabled={!picked.length} grow />}
      </> : undefined}>
      <Gate loading={loading || (!!token && !people && !error)} signedIn={!!token} say={say}>
        {!ready ? (
          <Card>
            <H2>{say('Please fill who, when and where first.')}</H2>
            <Btn testID="missing-circle-fill" label={say('Continue')} onPress={() => router.replace('/missing/interview?step=who')} />
          </Card>
        ) : <>
          <Card testID="missing-circle-people">
            <H2>{say('Who should know?')}</H2>
            {(people ?? []).map((p) => {
              const on = picked.includes(p.id);
              const before = told(p.id);
              return (
                <View key={p.id}>
                  <Tick testID={`missing-circle-${p.id}`} label={p.contact_name} on={on} onPress={() => pick(p.id)} disabled={busy} />
                  <Text style={ui.answerLabel}>{before ? say('Told on {at}', { at: stamp(before.told_at!) }) : say(p.invitee_user_id ? 'App alert and email' : 'Email')}</Text>
                  {on && <PersonLanguageRow link={p} token={token} onSaved={(change) => setPeople((l) => (l ?? []).map((x) => (x.id === p.id ? { ...x, ...change } : x)))} />}
                </View>
              );
            })}
            {people?.length === 0 && <Body>{say('No one in your circle has said yes yet. Add people you trust, or share the message another way.')}</Body>}
          </Card>
          {!people?.length && <LinkRow testID="missing-circle-add" icon="person-add-outline" title={say('Open Trusted Circle')} onPress={() => router.push('/women/trusted-circle')} />}
          <Card testID="missing-circle-message">
            <H2>{say('What they will read')}</H2>
            <View>{circleMessage(shareDetails(answers, words), owner, words).map((line) => <Text key={line} style={ui.answerValue}>{line}</Text>)}</View>
            {withPoster && <Body testID="missing-circle-with-poster">{`+ ${say('Missing poster')} (PDF)`}</Body>}
            {support?.photosAttached
              ? <Tick testID="missing-circle-photo" label={say("Show {name}'s photo")} on={photo} onPress={() => setPhoto((v) => !v)} disabled={busy} />
              : <LinkRow testID="missing-circle-add-photo" icon="camera-outline" title={say('Add a photo')} onPress={() => router.push('/missing/attachments')} />}
          </Card>
          <Body>{say('Illness, home address and what you suspect are never sent. They can see this until you say that {name} is found.')}</Body>
        </>}
      </Gate>
      <MessageLanguageSheet initial={startingMessageLanguage(voiceLang)} visible={asking} onPick={(code) => { void shareText(code); }} onClose={() => setAsking(false)} testID="missing-circle-language" />
    </Page>
  );
}
