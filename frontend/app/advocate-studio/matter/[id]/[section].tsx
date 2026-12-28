/** One part of a matter. The parts themselves are in src/studio/sections. */
import React from 'react';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { SECTION_TITLES, type SectionKey } from '@/src/studio/labels';
import { useMatter, type MatterCtx } from '@/src/studio/useMatter';
import { AttachCard } from '@/src/studio/attach';
import { Loading, Screen } from '@/src/studio/ui';
import { Ask } from '@/src/studio/sections/Ask';
import { Citations } from '@/src/studio/sections/Citations';
import { Contracts } from '@/src/studio/sections/Contracts';
import { Documents } from '@/src/studio/sections/Documents';
import { Draft } from '@/src/studio/sections/Draft';
import { Facts } from '@/src/studio/sections/Facts';
import { HandoverPacks } from '@/src/studio/sections/HandoverPacks';
import { History } from '@/src/studio/sections/History';
import { Instructions } from '@/src/studio/sections/Instructions';
import { Judgments } from '@/src/studio/sections/Judgments';
import { Orders } from '@/src/studio/sections/Orders';
import { Research } from '@/src/studio/sections/Research';
import { Review } from '@/src/studio/sections/Review';

const SECTIONS: Record<SectionKey, React.ComponentType<{ ctx: MatterCtx }>> = {
  instructions: Instructions, documents: Documents, facts: Facts, research: Research, draft: Draft, review: Review,
  citations: Citations, orders: Orders, contracts: Contracts, judgments: Judgments, handover: HandoverPacks, history: History, ask: Ask,
};

export default function MatterSection() {
  const router = useRouter();
  const { id, section } = useLocalSearchParams<{ id: string; section: string }>();
  const { matter, ...rest } = useMatter(id);
  const back = () => router.navigate(`/advocate-studio/matter/${id}` as any);
  if (!Object.prototype.hasOwnProperty.call(SECTIONS, section)) return <Redirect href={`/advocate-studio/matter/${id}` as any} />;
  const Part = SECTIONS[section as SectionKey];
  return (
    <Screen title={SECTION_TITLES[section as SectionKey]} subtitle={matter?.title} error={rest.error} onBack={back}>
      {matter?.is_owner && section !== 'documents' && section !== 'history' ? <AttachCard ctx={{ ...rest, matter }} section={section as SectionKey} /> : null}
      {matter ? <Part ctx={{ ...rest, matter }} /> : rest.error ? null : <Loading />}
    </Screen>
  );
}
