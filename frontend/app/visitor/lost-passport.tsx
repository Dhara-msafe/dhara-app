/** Visitor help: lost passport. Police report, embassy, exit permission. */
import React from 'react';
import { useRouter } from 'expo-router';
import { theme } from '@/src/theme';
import { openExternal } from '@/src/outbound';
import { FRRO_URL, TOURIST_HELPLINE } from '@/src/visitor/embassies';
import { EmbassyCard } from '@/src/visitor/EmbassyCard';
import { getStateLocalLang, useVisitorSessionOrRedirect } from '@/src/visitor/session';
import { Banner, Body, Btn, Dial, Small, SpeakForMe, Step, VisitorLoading, VisitorPage } from '@/src/visitor/ui';
import { wordsFor } from '@/src/visitor/words';

export default function VisitorLostPassport() {
  const router = useRouter();
  const session = useVisitorSessionOrRedirect();
  if (!session) {
    return <VisitorLoading />;
  }
  const t = wordsFor(session);
  const officerLang = getStateLocalLang(session.indianState).code;

  return (
    <VisitorPage t={t} title="pass">
      <Banner icon="document-outline" title={t('pass')} sub={`${session.indianStateName} · ${session.touristLang.native}`} color={theme.colors.primary} />
      <Step n={1} title={t('p1')}>
        <Body>{t('p1b')}</Body>
        <Btn label={t('p1lost')} icon="document-text-outline" onPress={() => router.push('/drafts/lost_item' as any)} testID="visitor-lost-report" />
        <Btn label={t('p1stolen')} icon="document-text-outline" onPress={() => router.push('/fir-draft' as any)} testID="visitor-stolen-report" />
        {t.code !== 'en' && <Small>{t('engForm')}</Small>}
        <SpeakForMe t={t} phrase="pass" lang={officerLang} />
      </Step>
      <Step n={2} title={t('p2')}>
        <Body>{t('p2b')}</Body>
        <EmbassyCard t={t} buttonLabel={t('pickEmb')} />
      </Step>
      <Step n={3} title={t('p3')}>
        <Body strong>{t('p3x')}</Body>
        <Body>{t('p3b')}</Body>
        <Btn label={t('frroBtn')} icon="globe-outline" onPress={() => { openExternal(FRRO_URL).catch(() => {}); }} />
      </Step>
      <Step n={4} title={t('p4')}>
        <Body>{t('p4b')}</Body>
        <Dial t={t} number={TOURIST_HELPLINE} note="1800 11 1363" />
      </Step>
    </VisitorPage>
  );
}
