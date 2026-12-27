/** Missing Person: the station did not register the FIR. Steps, and the letter to the SP. */
import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { DRAFT_LINE } from '@/src/draftNote';
import { saveHtmlAsPdf } from '@/src/letterPdf';
import { letterFileName, spLetterHtml } from '@/src/missing/letter';
import { LetterView } from '@/src/missing/LetterView';
import { DraftBadge } from '@/src/ui/DraftBadge';
import { letterPhotos } from '@/src/missing/support';
import { Body, Btn, CallBtn, Card, DateBox, Gate, H1, H2, Notice, Page, Steps, TextBox, ui } from '@/src/missing/ui';
import { useMissing } from '@/src/missing/useMissing';
import { useVoiceTyping } from '@/src/missing/useVoiceTyping';

export default function MissingRefusedScreen() {
  const router = useRouter();
  const m = useMissing();
  const { answers, say, token, loading, lang } = m;
  const voice = useVoiceTyping(token, m.voiceLang);
  const [open, setOpen] = useState(false);
  const [html, setHtml] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'save' | 'read' | null>(null);
  const [withoutPhoto, setWithoutPhoto] = useState(false);
  // These boxes are about the visit, not the complaint: its "true" tick stays.
  const patch = (change: Record<string, string>) => { setHtml(''); m.patch({ ...change, declaration: answers.declaration ?? '' }); };
  const run = async (kind: 'save' | 'read', skipPhoto = false) => {
    if (kind === 'read' && html) { setHtml(''); return; }
    setBusy(kind); setError(''); setWithoutPhoto(false);
    try {
      let photos: string[] = [];
      if (token && !skipPhoto) {
        try { photos = await letterPhotos(m.support, token, 1); } catch (e) { setWithoutPhoto(true); throw e; }
      }
      const letter = spLetterHtml({ answers, lang, say, photos });
      if (kind === 'read') setHtml(letter);
      else await saveHtmlAsPdf(letter, letterFileName('Letter_to_SP', answers.missing_name));
    } catch (e: any) { setError(e?.message || 'The letter could not be made. Please try again.'); }
    finally { setBusy(null); }
  };
  const back = () => (router.canGoBack() ? router.back() : router.replace('/missing/result'));

  return (
    <Page testID="missing-refused-screen" title={say('Your complaint draft')} onBack={back} backTestID="missing-refused-back">
      <Gate loading={loading} signedIn={!!token} say={say}>
        <View><H1>{say('If the police refuse')}</H1><Body>{say('Do these one by one. Move on if a step does not work.')}</Body></View>
        <Card><Steps items={[
          say('Ask to speak to the officer in charge (SHO).'),
          say('Show the complaint. It says the Supreme Court wants an FIR at once.'),
          say('Ask for a stamp and date on your copy.'),
          say('Note the name and rank of the officer.'),
        ]} /></Card>
        <Card>
          <H2>{say('Write to the Superintendent of Police')}</H2>
          <Body>{say('We fill the letter from your answers. Send it by post and keep the receipt.')}</Body>
          {!open ? <Btn testID="missing-sp-open" icon="document-text-outline" label={say('Make this draft letter')} onPress={() => setOpen(true)} /> : <>
            {!!voice.notice && <Notice>{say(voice.notice)}</Notice>}
            <DateBox id="refused_date" label={say('When did you go to the station?')} value={answers.refused_date ?? ''} onChange={(v) => patch({ refused_date: v })} say={say} />
            <TextBox id="police_station" label={say('Police station')} say={say} voice={voice} value={answers.police_station ?? ''} onChange={(v) => patch({ police_station: v })} />
            <TextBox id="refused_officer" label={say('Name and rank of the officer')} say={say} voice={voice} value={answers.refused_officer ?? ''} onChange={(v) => patch({ refused_officer: v })} />
            <TextBox id="refused_reason" label={say('What did they say?')} say={say} voice={voice} long value={answers.refused_reason ?? ''} onChange={(v) => patch({ refused_reason: v })} />
            <TextBox id="sp_district" label={say('District or city of the police office')} say={say} voice={voice} value={answers.sp_district ?? ''} onChange={(v) => patch({ sp_district: v })} />
            <Btn testID="missing-sp-save" icon="download-outline" label={say('Save as PDF or print')} busy={busy === 'save'} disabled={!!busy} onPress={() => run('save')} />
            <Btn testID="missing-sp-read" kind="light" icon={html ? 'eye-off-outline' : 'eye-outline'} label={say(html ? 'Hide it' : 'Read it')} busy={busy === 'read'} disabled={!!busy} onPress={() => run('read')} />
            {!!error && <Notice testID="missing-sp-error">{say(error)}</Notice>}
            {withoutPhoto && <Btn testID="missing-sp-no-photo" kind="light" label={say('Make it without photos')} onPress={() => run('save', true)} />}
            {!!html && <DraftBadge text={say(DRAFT_LINE)} />}
            {!!html && <LetterView html={html} title={say('Write to the Superintendent of Police')} />}
          </>}
        </Card>
        <Card>
          <H2>{say('Still no FIR?')}</H2>
          <Body>{say('You can go to the Magistrate. A free legal aid lawyer can help you.')}</Body>
          <View style={ui.row}><CallBtn number="15100" label={say('Free legal help (NALSA)')} /></View>
        </Card>
      </Gate>
    </Page>
  );
}
