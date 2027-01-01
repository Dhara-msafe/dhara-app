/**
 * Step 1 of Head Out: a location reminder every time Head Out is opened, then
 * a quiet status line (LocationReadinessCard). Nothing uses location until the
 * person has answered. The permissions themselves are asked on the first
 * set-up screen; only someone who skipped that sees the full notice here.
 */
import React, { useEffect, useState } from 'react';
import { Pressable, Text } from 'react-native';
import { useAuth } from '@/src/auth';
import { theme } from '@/src/theme';
import { focusRingStyle } from '@/src/a11yFocus';
import { FONT_SCALE_CAP } from '@/src/ui/sizeClass';
import { guideBlocked, useGuideBlocker } from '@/src/guide/guideRegistry';
import { BgTrackingDisclosure } from '@/src/women/BgTrackingDisclosure';
import { LocationReadinessCard } from '@/src/women/LocationReadinessCard';
import { agreeBgNotice, BG_NOTICE_NEEDED, bgNoticeAgreed, bgNoticeDeclinedAtSetup, declineBgNotice, setTripLocationOff, tripLocationOff } from '@/src/women/bgNotice';
import { confirmShareLocation } from '@/src/permissions/PermissionWhy';

type Answer = 'checking' | 'ask' | 'agreed' | 'declined' | 'off';
/** 'before' = answered earlier on this trip, 'now' = just answered yes, 'no' = location stays off. */
export type NoticeAnswer = 'before' | 'now' | 'no';

export function LocationNoticeGate({ editing, onAnswered }: {
  /** Back to change the place of the same trip: keep the earlier answer. */
  editing: boolean;
  onAnswered: (when: NoticeAnswer) => void;
}) {
  const { user } = useAuth();
  const userId = user?.id;
  const [answer, setAnswer] = useState<Answer>('checking');
  const [askNow, setAskNow] = useState(false);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Wait for the first-open card (or the Shield PIN) to close: one at a time.
    const showWhenFree = (agreed: boolean, appOpenOnly: boolean) => {
      if (!alive) return;
      if (guideBlocked()) { timer = setTimeout(() => showWhenFree(agreed, appOpenOnly), 300); return; }
      if (!agreed && !appOpenOnly) { setAnswer('ask'); return; }
      // Turned off in the phone's settings: the page itself explains that.
      void confirmShareLocation().then((yes) => {
        if (!alive) return;
        setTripLocationOff(!yes);
        if (yes && !agreed) declineBgNotice(); // this trip shares while the app is open
        setAnswer(!yes ? 'off' : agreed ? 'agreed' : 'declined');
        onAnswered(yes ? 'now' : 'no');
      });
    };
    void (BG_NOTICE_NEEDED ? Promise.all([bgNoticeAgreed(userId), bgNoticeDeclinedAtSetup()]) : Promise.resolve([true, false])).then(([ok, appOpenOnly]) => {
      if (!alive) return;
      if (editing) {
        const off = tripLocationOff();
        setAnswer(off ? 'off' : ok ? 'agreed' : 'declined');
        onAnswered(off ? 'no' : 'before');
        return;
      }
      showWhenFree(ok, appOpenOnly);
    });
    return () => { alive = false; if (timer) clearTimeout(timer); };
  }, [userId, editing, onAnswered]);
  useGuideBlocker('ho-notice', answer === 'ask');

  if (answer === 'checking' || answer === 'off') return null;
  if (answer === 'ask') {
    return (
      <BgTrackingDisclosure
        visible
        onAgree={() => { setTripLocationOff(false); void agreeBgNotice(userId); setAskNow(true); setAnswer('agreed'); onAnswered('now'); }}
        onDecline={() => { setTripLocationOff(false); declineBgNotice(); setAnswer('declined'); onAnswered('now'); }}
      />
    );
  }
  return (
    <>
      <LocationReadinessCard askAllTheTime={answer === 'agreed'} askNow={askNow} />
      {BG_NOTICE_NEEDED && answer === 'declined' && (
        <Pressable
          testID="headout-app-open-only"
          onPress={() => setAnswer('ask')}
          style={(s) => [{ minHeight: 44, justifyContent: 'center' }, focusRingStyle(s)]}
          accessibilityRole="button"
        >
          <Text maxFontSizeMultiplier={FONT_SCALE_CAP.body} style={{ fontSize: 13.5, lineHeight: 20, color: theme.colors.navy, textDecorationLine: 'underline' }}>
            Your location is shared only while DHARA is open. Change
          </Text>
        </Pressable>
      )}
    </>
  );
}
