import "server-only";

/**
 * Address search for shop locations (OpenStreetMap Nominatim, no key needed; only a few searches when an owner
 * sets the shop location). GEOCODER_URL can point to another Nominatim-compatible service (tests use a local fake).
 * Only the typed text and coordinates are sent — never who is asking.
 */
export type Place = { label: string; lat: number; lng: number };

const BASE = () => (process.env.GEOCODER_URL || "https://nominatim.openstreetmap.org").replace(/\/+$/, "");
const HEADERS = { "User-Agent": "AbiyeShopLocation/1.0", Accept: "application/json" };

function place(x: { display_name?: unknown; lat?: unknown; lon?: unknown }): Place | null {
  const lat = Number(x.lat);
  const lng = Number(x.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { label: String(x.display_name ?? "").slice(0, 300), lat, lng };
}

/** Up to 6 places in Ethiopia that match the text. */
export async function searchPlaces(q: string, lang: "en" | "am"): Promise<Place[]> {
  const url = `${BASE()}/search?format=jsonv2&limit=6&countrycodes=et&accept-language=${lang}&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(7000), cache: "no-store" });
  if (!res.ok) throw new Error(`geocoder ${res.status}`);
  const data = (await res.json()) as unknown;
  return (Array.isArray(data) ? data : []).map(place).filter((p): p is Place => !!p);
}

/** A readable address for a point (used after "Use my current location"); null when unknown. */
export async function placeName(lat: number, lng: number, lang: "en" | "am"): Promise<string | null> {
  const url = `${BASE()}/reverse?format=jsonv2&zoom=18&accept-language=${lang}&lat=${lat}&lon=${lng}`;
  try {
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(7000), cache: "no-store" });
    if (!res.ok) return null;
    const p = place((await res.json()) as { display_name?: unknown; lat?: unknown; lon?: unknown });
    return p?.label || null;
  } catch {
    return null;
  }
}
