/**
 * 21 Dec 2026 (Callistus: re-routing must be quick and precise, app open or
 * not). The server re-plans the route from her location uploads. Each upload
 * says which route the phone holds (`route_v` = that route's computed_at,
 * "" for none); when the server holds a different one it sends it back, and
 * the phone takes it, so her screen, the lock-screen checks and her trusted
 * circle all follow the same line.
 */
export interface ServerRoute {
  points: [number, number][];
  distanceM: number | null;
  durationS: number | null;
  fromLat: number | null;
  fromLng: number | null;
  computedAt: string;
}

export function withRouteVersion(url: string, routeV: string | null | undefined): string {
  return `${url}${url.includes('?') ? '&' : '?'}route_v=${encodeURIComponent(routeV ?? '')}`;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The route in an upload answer, or null when there is none / it is malformed. */
export function parseServerRoute(body: unknown): ServerRoute | null {
  const r = (body as { route?: any } | null)?.route;
  if (!r || typeof r !== 'object' || typeof r.computed_at !== 'string' || !Array.isArray(r.points)) return null;
  const points = (r.points as unknown[]).filter(
    (p): p is [number, number] => Array.isArray(p) && p.length === 2
      && num(p[0]) != null && num(p[1]) != null && Math.abs(p[0] as number) <= 90 && Math.abs(p[1] as number) <= 180,
  );
  if (points.length < 2) return null;
  return {
    points, distanceM: num(r.distance_m), durationS: num(r.duration_s),
    fromLat: num(r.from_lat), fromLng: num(r.from_lng), computedAt: r.computed_at,
  };
}
