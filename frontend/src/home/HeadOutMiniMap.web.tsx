/**
 * Small, look-only map for the Home "Head Out is on" card (owner, 21 Dec
 * 2026) — web. Shows her dot and the place she is going to; it cannot be
 * moved or zoomed, a tap on the card opens the full Head Out map.
 *
 * Shares the one Google Maps loader with ActiveJourneyMap.web.tsx (no `id`).
 * Positions are handed in by the card; this file never asks for location.
 * If the map cannot load (no key, script blocked) it tells the card through
 * onWorking(false), and the card then shows without a map.
 */
import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { GoogleMap, Marker, useJsApiLoader } from '@react-google-maps/api';
import { GOOGLE_MAPS_WEB_API_KEY } from '@/src/webRuntimeConfig';

export type MiniMapProps = {
  currentLat: number;
  currentLng: number;
  destLat: number;
  destLng: number;
  width: number;
  height: number;
  /** false as soon as the map is known not to work; true once it has drawn. */
  onWorking?: (ok: boolean) => void;
};

const OPTIONS: google.maps.MapOptions = {
  disableDefaultUI: true,
  clickableIcons: false,
  gestureHandling: 'none',
  keyboardShortcuts: false,
  draggable: false,
};

export function HeadOutMiniMap({ currentLat, currentLng, destLat, destLng, width, height, onWorking }: MiniMapProps) {
  const key = GOOGLE_MAPS_WEB_API_KEY;
  const { isLoaded, loadError } = useJsApiLoader({ googleMapsApiKey: key });
  const mapRef = useRef<google.maps.Map | null>(null);
  const [ready, setReady] = useState(false);

  const failed = !key || !!loadError;
  useEffect(() => { if (failed) onWorking?.(false); }, [failed, onWorking]);
  useEffect(() => { if (ready) onWorking?.(true); }, [ready, onWorking]);

  // Keep both points in view as she moves.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || typeof google === 'undefined') return;
    const bounds = new google.maps.LatLngBounds();
    bounds.extend({ lat: currentLat, lng: currentLng });
    bounds.extend({ lat: destLat, lng: destLng });
    map.fitBounds(bounds, 22);
  }, [ready, currentLat, currentLng, destLat, destLng]);

  if (failed || !isLoaded) return <View style={{ width, height }} testID="home-headout-map-loading" />;

  return (
    <View style={{ width, height }} pointerEvents="none" testID="home-headout-map" aria-hidden>
      <GoogleMap
        mapContainerStyle={{ width: `${width}px`, height: `${height}px` }}
        center={{ lat: destLat, lng: destLng }}
        zoom={14}
        options={OPTIONS}
        onLoad={(map) => { mapRef.current = map; setReady(true); }}
        onUnmount={() => { mapRef.current = null; }}
      >
        <Marker position={{ lat: destLat, lng: destLng }} title="Destination" clickable={false} />
        <Marker
          position={{ lat: currentLat, lng: currentLng }}
          title="You"
          clickable={false}
          icon={{ path: 0, scale: 6, fillColor: '#1E5BD0', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2.5 }}
        />
      </GoogleMap>
    </View>
  );
}
