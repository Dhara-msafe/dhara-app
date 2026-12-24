/**
 * Where the person was last seen: words first, then an optional map pin.
 * The map opens only once there is a real point (a search result, or "I am at
 * this place now"), so it never shows a pin that nobody chose.
 */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as Location from 'expo-location';
import { DestinationMapPicker } from '../women/DestinationMapPicker';
import { fetchPlacesTextSearch, type NearbyPlace } from '../women/api';
import type { MissingLocation } from './support';
import { Btn, LinkRow, Notice, TextBox } from './ui';
import type { VoiceTyping } from './useVoiceTyping';
import type { Say } from './words';

export const NO_LOCATION = 'Your location is not available. Allow it in your settings, or type the place.';

/** One reading of where this device is. Asks for permission when needed. */
export async function currentPoint(): Promise<MissingLocation> {
  let permission = await Location.getForegroundPermissionsAsync();
  if (!permission.granted) permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted) throw new Error(NO_LOCATION);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const { coords } = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(NO_LOCATION)), 15000); }),
    ]);
    return { latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy ?? undefined, source: 'gps' };
  } finally { clearTimeout(timer); }
}

export function PlaceBox({ label, value, onText, location, onLocation, voice, token, say, bad, onMapTouch }: {
  label: string; value: string; onText: (v: string) => void;
  location?: MissingLocation; onLocation: (l: MissingLocation | undefined) => void;
  voice: VoiceTyping; token: string | null | undefined; say: Say; bad?: boolean; onMapTouch: (active: boolean) => void;
}) {
  const [busy, setBusy] = useState<'search' | 'here' | null>(null);
  const [found, setFound] = useState<NearbyPlace[]>([]);
  const [note, setNote] = useState('');
  const [recenter, setRecenter] = useState(0);

  const put = (l: MissingLocation) => { onLocation(l); setRecenter((n) => n + 1); setFound([]); };
  const search = async () => {
    if (!token || !value.trim() || busy) return;
    setBusy('search'); setNote(''); setFound([]);
    try {
      const list = (await fetchPlacesTextSearch(value.trim(), token, location?.latitude, location?.longitude)).slice(0, 4);
      setFound(list);
      if (!list.length) setNote('We could not find it on the map. What you typed is enough.');
    } catch { setNote('The map search is not working now. What you typed is enough.'); }
    finally { setBusy(null); }
  };
  const here = async () => {
    if (busy) return;
    setBusy('here'); setNote('');
    try { put(await currentPoint()); } catch { setNote(NO_LOCATION); } finally { setBusy(null); }
  };

  return (
    <View style={s.gap}>
      <TextBox id="last_seen_place" label={label} value={value} onChange={onText} voice={voice} say={say} bad={bad} onSubmit={search} />
      <View style={s.row}>
        <Btn testID="missing-place-search" kind="light" icon="search" label={say('Find on map')} onPress={search} busy={busy === 'search'} disabled={!value.trim()} grow />
        <Btn testID="missing-place-here" kind="light" icon="locate" label={say('I am there now')} onPress={here} busy={busy === 'here'} grow />
      </View>
      {!!note && <Notice testID="missing-place-note">{say(note)}</Notice>}
      {found.map((p, i) => <LinkRow key={p.place_id} testID={`missing-place-${i}`} icon="location-outline" title={p.name} sub={p.address}
        onPress={() => { onText([p.name, p.address].filter(Boolean).join(', ')); put({ latitude: p.latitude, longitude: p.longitude, source: 'manual' }); }} />)}
      {!!location && <>
        <DestinationMapPicker testID="missing-map" latitude={location.latitude} longitude={location.longitude} radiusMeters={100} mapHeight={240} pinTitle={say('Last seen: place')} hint={say('Move the pin if it is not on the right place.')} recenterKey={recenter}
          onPositionChange={(latitude, longitude) => onLocation({ latitude, longitude, source: 'manual' })} {...{ onInteractionChange: onMapTouch }} />
        <Btn testID="missing-place-clear" kind="light" icon="close" label={say('Remove the pin')} onPress={() => onLocation(undefined)} />
      </>}
    </View>
  );
}
const s = StyleSheet.create({ gap: { gap: 12 }, row: { flexDirection: 'row', gap: 10 } });
