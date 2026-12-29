/** Visitor help: online fraud. Dial 1930, keep proof, report it. */
import React from 'react';
import { useRouter } from 'expo-router';
import { theme } from '@/src/theme';
import { openExternal } from '@/src/outbound';
import { getStateLocalLang, useVisitorSessionOrRedirect } from '@/src/visitor/session';
import { Banner, Body, Btn, Dial, Small, SpeakForMe, Step, VisitorLoading, VisitorPage } from '@/src/visitor/ui';
import { wordsFor } from '@/src/visitor/words';

const C = theme.colors;

const CYBER_URL = 'https://cybercrime.gov.in';

export default function VisitorCyberFraud() {
  const router = useRouter();
  const session = useVisitorSessionOrRedirect();
  if (!session) {
    return <VisitorLoading />;
  }
  const t = wordsFor(session);

  return (
    <VisitorPage t={t} title="fraud">
      <Banner icon="shield-outline" title={t('fraud')} sub={t('fTop')} color={C.primary} />
      <Step n={1} title={t('f1')} color={C.primary}>
        <Body>{t('f1b')}</Body>
        <Dial t={t} number="1930" />
      </Step>
      <Step n={2} title={t('f2')} color={C.primary}>
        <Body>{t('f2b')}</Body>
      </Step>
      <Step n={3} title={t('f3')} color={C.primary}>
        <Body>{t('f3b')}</Body>
        <Btn label={t('f3btn')} icon="globe-outline" color={C.primary} onPress={() => { openExternal(CYBER_URL).catch(() => {}); }} />
      </Step>
      <Step n={4} title={t('f4')} color={C.primary}>
        <Body>{t('f4b')}</Body>
        <Btn label={t('f4btn')} icon="document-text-outline" color={C.primary} onPress={() => router.push('/fir-draft' as any)} />
        {t.code !== 'en' && <Small>{t('engForm')}</Small>}
        <SpeakForMe t={t} phrase="fraud" lang={getStateLocalLang(session.indianState).code} />
      </Step>
    </VisitorPage>
  );
}
