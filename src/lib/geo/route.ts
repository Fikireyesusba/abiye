import "server-only";

/**
 * Road route between two points for the admin courier map (OSRM-compatible service, no key needed; default the
 * public OpenStreetMap router). ROUTER_URL can point to another OSRM-compatible service (tests use a local fake).
 * Only the two points are sent. Points are rounded to about 50 m and answers are cached for 5 minutes, so the
 * 30-second map refresh does not ask again while a courier stands still. Null when no route is found in time.
 */
export type Route = { points: [number, number][]; km: number; minutes: number };

const BASE = () => (process.env.ROUTER_URL || "https://router.project-osrm.org").replace(/\/+$/, "");
const r = (n: number) => Math.round(n * 2000) / 2000;

export async function roadRoute(from: { lat: number; lng: number }, to: { lat: number; lng: number }): Promise<Route | null> {
  const url = `${BASE()}/route/v1/driving/${r(from.lng)},${r(from.lat)};${r(to.lng)},${r(to.lat)}?overview=simplified&geometries=geojson&alternatives=false&steps=false`;
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "AbiyeCourierMap/1.0", Accept: "application/json" },
      signal: AbortSignal.timeout(4000),
      next: { revalidate: 300 },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { code?: string; routes?: { distance?: number; duration?: number; geometry?: { coordinates?: unknown } }[] };
    const route = data.code === "Ok" ? data.routes?.[0] : undefined;
    const coords = route?.geometry?.coordinates;
    if (!route || !Array.isArray(coords)) return null;
    const points = coords
      .map((c) => (Array.isArray(c) ? [Number(c[1]), Number(c[0])] as [number, number] : null))
      .filter((p): p is [number, number] => !!p && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180)
      .slice(0, 2000);
    if (points.length < 2) return null;
    return { points, km: Math.round(Number(route.distance ?? 0) / 10) / 100, minutes: Math.max(1, Math.round(Number(route.duration ?? 0) / 60)) };
  } catch {
    return null;
  }
}
