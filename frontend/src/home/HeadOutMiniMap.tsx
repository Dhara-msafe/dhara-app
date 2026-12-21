/**
 * Small, look-only map for the Home "Head Out is on" card (owner, 21 Dec
 * 2026) — phone app. Shows her dot and the place she is going to; it cannot
 * be moved or zoomed, a tap on the card opens the full Head Out map.
 *
 * Android draws it in lite mode (a still picture that Google refreshes), so
 * it costs far less memory and battery than the full journey map.
 * Positions are handed in by the card; this file never asks for location.
 */
import React, { useEffect, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';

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

/** A region that holds both points with a little room around them. */
export function regionFor(aLat: number, aLng: number, bLat: number, bLng: number) {
  return {
    latitude: (aLat + bLat) / 2,
    longitude: (aLng + bLng) / 2,
    latitudeDelta: Math.max(0.006, Math.abs(aLat - bLat) * 1.7),
    longitudeDelta: Math.max(0.006, Math.abs(aLng - bLng) * 1.7),
  };
}

export function HeadOutMiniMap({ currentLat, currentLng, destLat, destLng, width, height, onWorking }: MiniMapProps) {
  const mapRef = useRef<any>(null);
  const region = regionFor(currentLat, currentLng, destLat, destLng);

  useEffect(() => {
    // Lite mode ignores animateToRegion on some phones; the region prop below covers those.
    try { mapRef.current?.animateToRegion?.(region, 300); } catch { /* region prop still applies */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [region.latitude, region.longitude, region.latitudeDelta, region.longitudeDelta]);

  return (
    <View style={{ width, height }} pointerEvents="none" testID="home-headout-map" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        provider={PROVIDER_GOOGLE}
        userInterfaceStyle="light"
        liteMode={Platform.OS === 'android'}
        region={region}
        scrollEnabled={false}
        zoomEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        toolbarEnabled={false}
        showsUserLocation={false}
        showsMyLocationButton={false}
        showsCompass={false}
        onMapReady={() => onWorking?.(true)}
      >
        <Marker coordinate={{ latitude: destLat, longitude: destLng }} tracksViewChanges={false} />
        <Marker coordinate={{ latitude: currentLat, longitude: currentLng }} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
          <View style={s.dotOuter}><View style={s.dotInner} /></View>
        </Marker>
      </MapView>
    </View>
  );
}

const s = StyleSheet.create({
  dotOuter: { width: 20, height: 20, borderRadius: 10, backgroundColor: 'rgba(30,91,208,0.25)', alignItems: 'center', justifyContent: 'center' },
  dotInner: { width: 11, height: 11, borderRadius: 6, backgroundColor: '#1E5BD0', borderWidth: 2, borderColor: '#fff' },
});
