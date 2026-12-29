/**
 * Step 1 of Head Out: the location notice first, then the phone's own
 * questions (LocationReadinessCard). Nothing asks for location until the
 * person has answered the notice. Android only; elsewhere it is just the card.
 */
import React, { useEffect, useState } from 'react';
import { useAuth } from '@/src/auth';
import { guideBlocked, useGuideBlocker } from '@/src/guide/guideRegistry';
import { BgTrackingDisclosure } from '@/src/women/BgTrackingDisclosure';
import { LocationReadinessCard } from '@/src/women/LocationReadinessCard';
import { agreeBgNotice, BG_NOTICE_NEEDED, bgNoticeAgreed, bgNoticeDeclined, declineBgNotice } from '@/src/women/bgNotice';

type Answer = 'checking' | 'ask' | 'agreed' | 'declined';

export function LocationNoticeGate({ onAnswered }: {
  /** 'before' = answered earlier, 'now' = just answered. Location may be asked for from here on. */
  onAnswered: (when: 'before' | 'now') => void;
}) {
  const { user } = useAuth();
  const userId = user?.id;
  const [answer, setAnswer] = useState<Answer>(BG_NOTICE_NEEDED ? 'checking' : 'agreed');

  useEffect(() => {
    if (!BG_NOTICE_NEEDED) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Wait for the first-open card (or the Shield PIN) to close: one at a time.
    const showWhenFree = () => {
      if (!alive) return;
      if (guideBlocked()) { timer = setTimeout(showWhenFree, 300); return; }
      setAnswer('ask');
    };
    void bgNoticeAgreed(userId).then((ok) => {
      if (!alive) return;
      if (ok || bgNoticeDeclined()) { setAnswer(ok ? 'agreed' : 'declined'); onAnswered('before'); }
      else showWhenFree();
    });
    return () => { alive = false; if (timer) clearTimeout(timer); };
  }, [userId, onAnswered]);
  useGuideBlocker('ho-notice', answer === 'ask');

  if (answer === 'checking') return null;
  if (answer === 'ask') {
    return (
      <BgTrackingDisclosure
        visible
        onAgree={() => { void agreeBgNotice(userId); setAnswer('agreed'); onAnswered('now'); }}
        onDecline={() => { declineBgNotice(); setAnswer('declined'); onAnswered('now'); }}
      />
    );
  }
  return <LocationReadinessCard askAllTheTime={answer === 'agreed'} />;
}
