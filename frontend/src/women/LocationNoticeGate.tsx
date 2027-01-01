/**
 * Step 1 of Head Out: a location reminder every time Head Out is opened, then
 * the phone's own checks (LocationReadinessCard). Nothing uses location until
 * the person has answered. On Android the first one is the full notice; once
 * agreed, the short "Share your location?" card shows, as on iPhone and web.
 */
import React, { useEffect, useState } from 'react';
import { useAuth } from '@/src/auth';
import { guideBlocked, useGuideBlocker } from '@/src/guide/guideRegistry';
import { BgTrackingDisclosure } from '@/src/women/BgTrackingDisclosure';
import { LocationReadinessCard } from '@/src/women/LocationReadinessCard';
import { agreeBgNotice, BG_NOTICE_NEEDED, bgNoticeAgreed, declineBgNotice, setTripLocationOff, tripLocationOff } from '@/src/women/bgNotice';
import { askWithWhy } from '@/src/permissions/PermissionWhy';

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

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Wait for the first-open card (or the Shield PIN) to close: one at a time.
    const showWhenFree = (agreed: boolean) => {
      if (!alive) return;
      if (guideBlocked()) { timer = setTimeout(() => showWhenFree(agreed), 300); return; }
      if (!agreed) { setAnswer('ask'); return; }
      // Turned off in the phone's settings: the page itself explains that.
      void askWithWhy('location', { everyTime: true, blockedCard: false }).then((yes) => {
        if (!alive) return;
        setTripLocationOff(!yes);
        setAnswer(yes ? 'agreed' : 'off');
        onAnswered(yes ? 'now' : 'no');
      });
    };
    void (BG_NOTICE_NEEDED ? bgNoticeAgreed(userId) : Promise.resolve(true)).then((ok) => {
      if (!alive) return;
      if (editing) {
        const off = tripLocationOff();
        setAnswer(off ? 'off' : ok ? 'agreed' : 'declined');
        onAnswered(off ? 'no' : 'before');
        return;
      }
      showWhenFree(ok);
    });
    return () => { alive = false; if (timer) clearTimeout(timer); };
  }, [userId, editing, onAnswered]);
  useGuideBlocker('ho-notice', answer === 'ask');

  if (answer === 'checking' || answer === 'off') return null;
  if (answer === 'ask') {
    return (
      <BgTrackingDisclosure
        visible
        onAgree={() => { setTripLocationOff(false); void agreeBgNotice(userId); setAnswer('agreed'); onAnswered('now'); }}
        onDecline={() => { setTripLocationOff(false); declineBgNotice(); setAnswer('declined'); onAnswered('now'); }}
      />
    );
  }
  return <LocationReadinessCard askAllTheTime={answer === 'agreed'} />;
}
