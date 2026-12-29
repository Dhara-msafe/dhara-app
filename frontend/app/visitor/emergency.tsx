/** Visitor help: emergency. Dial 112, find the police, tell the embassy. */
import React from 'react';
import { theme } from '@/src/theme';
import { openExternal } from '@/src/outbound';
import { getStateLocalLang, useVisitorSessionOrRedirect } from '@/src/visitor/session';
import { EmbassyCard } from '@/src/visitor/EmbassyCard';
import { Banner, Body, Btn, Dial, SpeakForMe, Step, VisitorLoading, VisitorPage } from '@/src/visitor/ui';
import { wordsFor } from '@/src/visitor/words';

const C = theme.colors;

// Opens the phone's own map, which knows where the person is, so this works
// without an account and without giving DHARA the location.
const POLICE_MAP = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('police station near me')}`;

export default function VisitorEmergency() {
  const session = useVisitorSessionOrRedirect();
  if (!session) {
    return <VisitorLoading />;
  }
  const t = wordsFor(session);
  const officerLang = getStateLocalLang(session.indianState).code;

  return (
    <VisitorPage t={t} title="emg">
      <Banner icon="alert-circle" title={t('emg')} sub={t('emgTop')} color={C.primary} />
      <Step n={1} title={t('e1')} color={C.primary}>
        <Body>{t('e1b')}</Body>
        <Dial t={t} number="112" />
        <SpeakForMe t={t} phrase="help" lang={officerLang} />
      </Step>
      <Step n={2} title={t('e2')} color={C.primary}>
        <Body>{t('e2b')}</Body>
        <Btn label={t('e2btn')} icon="navigate" color={C.primary} onPress={() => { openExternal(POLICE_MAP).catch(() => {}); }} />
        <SpeakForMe t={t} phrase="police" lang={officerLang} />
      </Step>
      <Step n={3} title={t('e3')} color={C.primary}>
        <Body>{t('e3b')}</Body>
        <EmbassyCard t={t} buttonLabel={t('e3btn')} color={C.primary} />
      </Step>
    </VisitorPage>
  );
}
