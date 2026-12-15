/**
 * Family Journey — choose the destination.
 * Route: /family-journey/place
 *
 * 15 Dec 2026 (Callistus): the same place search as Head Out — search an
 * address, pick on the map, use current location, Saved places and Recent.
 * It reuses Head Out's own screen (DestinationChooser), so both features
 * behave the same and get the same fixes.
 *
 * The pick is stored only in this phone's journey record (store.ts). The
 * search itself uses DHARA's server, exactly as Head Out's does; nothing
 * about the journey is sent anywhere.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { theme } from '@/src/theme';
import { DestinationChooser } from '@/app/women/head-out/destination';
import type { DestinationValue } from '@/src/women/DestinationPicker';
import { emptyJourney, loadJourney, saveJourney, useFamilyJourneyEnabled, type Journey } from '@/src/familyJourney/store';
import { FamilyJourneyOff, fjStyles } from '@/src/familyJourney/ui';

/** Arrival area isn't used by Family Journey; Head Out's default size keeps
 * the map circle familiar. */
const DEFAULT_RADIUS_M = 200;

export default function FamilyJourneyPlace() {
  const router = useRouter();
  const { enabled, loaded } = useFamilyJourneyEnabled();
  const [journey, setJourney] = useState<Journey | null>(null);

  useEffect(() => {
    let alive = true;
    loadJourney().then(j => { if (alive) setJourney(j ?? emptyJourney()); });
    return () => { alive = false; };
  }, []);

  const onProceed = useCallback(async (final: DestinationValue) => {
    const base = journey ?? emptyJourney();
    await saveJourney({
      ...base,
      destination: final.label.slice(0, 80),
      destLat: final.latitude ?? null,
      destLng: final.longitude ?? null,
      savedPlaceId: final.savedPlaceId,
    });
    if (router.canGoBack()) router.back();
    else router.replace('/family-journey/new');
  }, [journey, router]);

  if (loaded && !enabled) return <FamilyJourneyOff />;
  if (!journey) {
    return (
      <View style={[fjStyles.root, { alignItems: 'center', justifyContent: 'center' }]}>
        <ActivityIndicator color={theme.colors.navy} />
      </View>
    );
  }

  return (
    <DestinationChooser
      initial={{
        label: journey.destination,
        radiusMeters: DEFAULT_RADIUS_M,
        savedPlaceId: journey.savedPlaceId,
        latitude: journey.destLat ?? null,
        longitude: journey.destLng ?? null,
      }}
      onProceed={onProceed}
      title="Family Journey"
      subtitle="Choose the place for this journey"
      showReadinessCard={false}
      nextLabel="Use this place"
      nextA11yLabel="Use this place for the journey"
    />
  );
}
