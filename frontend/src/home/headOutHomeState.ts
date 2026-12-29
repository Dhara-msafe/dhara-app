/**
 * What the Home screen shows about a running Head Out trip (owner, 21 Dec
 * 2026): one card under the greeting, only while a trip is on.
 *
 * Pure rules, no storage and no clock of their own, so they can be tested.
 * The trip itself is owned by app/women/head-out/index.tsx; Home only READS
 * the same saved session ('ws_head_out_session') and never changes it.
 */
import { hasExpired, localDeadlineAtMs, secondsLeft, type CountdownInput } from '../safety/serverClock';

/** Same key the Head Out screens use. Home reads it, never writes it. */
export const HEAD_OUT_SESSION_KEY = 'ws_head_out_session';

/** Only the fields Home needs from the saved Head Out session. */
export type SavedTrip = {
  destination?: string;
  startTime?: number;
  durationMins?: number;
  latitude?: number | null;
  longitude?: number | null;
  locationConsent?: boolean;
  pendingSafe?: boolean;
  pendingRevoke?: boolean;
  helpSentAt?: number | null;
  serverDeadlineAt?: string | null;
  clockOffsetMs?: number;
};

export type HomeTrip = {
  destination: string;
  /** Whole minutes until the check-in is due; 0 once it is due. */
  minutesLeft: number;
  /** The check-in time has passed and she has not checked in. */
  missed: boolean;
  /** A help alert went out and she hasn't said she is safe since. */
  helpOpen: boolean;
  /** She ended the trip and the phone is still telling the server. */
  closing: boolean;
  /** Check-in time on THIS phone's clock, for "check in by 11:42 PM". */
  dueAtMs: number;
  /** The place she chose, when it has a map position. */
  dest: { lat: number; lng: number } | null;
  /** She allowed location for this trip, so Home may show where she is. */
  canShowPosition: boolean;
};

function validCoord(lat: unknown, lng: unknown): boolean {
  return typeof lat === 'number' && typeof lng === 'number' &&
    Number.isFinite(lat) && Number.isFinite(lng) &&
    Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
}

/** Parse the saved session text. Anything unreadable means "no trip". */
export function parseSavedTrip(raw: string | null | undefined): SavedTrip | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? (v as SavedTrip) : null;
  } catch {
    return null;
  }
}

/**
 * The Home card for a saved trip, or null when Home must show nothing:
 * no trip, a broken record, or Head Out switched off.
 */
export function homeTrip(saved: SavedTrip | null, nowMs: number, headOutEnabled = true): HomeTrip | null {
  if (!headOutEnabled || !saved) return null;
  const { startTime, durationMins } = saved;
  if (typeof startTime !== 'number' || typeof durationMins !== 'number') return null;
  if (!Number.isFinite(startTime) || !Number.isFinite(durationMins) || durationMins <= 0) return null;
  const clock: CountdownInput = {
    serverDeadlineAt: saved.serverDeadlineAt,
    clockOffsetMs: saved.clockOffsetMs,
    localDeadlineMs: startTime + durationMins * 60 * 1000,
  };
  const missed = hasExpired(clock, nowMs);
  const hasDest = validCoord(saved.latitude, saved.longitude);
  return {
    destination: (saved.destination || '').trim(),
    minutesLeft: missed ? 0 : Math.ceil(secondsLeft(clock, nowMs) / 60),
    missed,
    helpOpen: !!saved.helpSentAt,
    closing: !!saved.pendingSafe,
    dueAtMs: localDeadlineAtMs(clock, nowMs),
    dest: hasDest ? { lat: saved.latitude as number, lng: saved.longitude as number } : null,
    canShowPosition: !!saved.locationConsent && !saved.pendingSafe && !saved.pendingRevoke,
  };
}

/**
 * The mini map is drawn only when the trip is on AND location is working:
 * she allowed location for this trip, the place has a map position, and the
 * phone has a live reading right now. Otherwise the card shows without a map.
 */
export function showTripMap(trip: HomeTrip | null, live: { latitude: number; longitude: number } | null): boolean {
  return !!trip && !!trip.dest && trip.canShowPosition && !!live && validCoord(live.latitude, live.longitude);
}

/** "12 min", "1 hr 5 min", "2 hr". */
export function minutesLabel(mins: number): string {
  const m = Math.max(0, Math.round(mins));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} hr ${r} min` : `${h} hr`;
}

/** Greeting for the hour on this phone (0-23). */
export function dayGreeting(hour: number): 'home.goodMorning' | 'home.goodAfternoon' | 'home.goodEvening' {
  if (hour >= 5 && hour < 12) return 'home.goodMorning';
  if (hour >= 12 && hour < 17) return 'home.goodAfternoon';
  return 'home.goodEvening';
}
