/**
 * A random id for this phone's browser (kept in localStorage), sent with the courier's location so the office knows
 * which phone is tracked. Changing phones: the new phone gets its own id and takes over once it sends its location.
 * It identifies the phone only — nothing personal.
 */
const KEY = "abiye-courier-device";

function randomId(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b); // available everywhere (randomUUID only on HTTPS pages)
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export function courierDeviceId(): string {
  try {
    const have = localStorage.getItem(KEY);
    if (have && /^[A-Za-z0-9_-]{8,64}$/.test(have)) return have;
    const id = randomId();
    localStorage.setItem(KEY, id);
    return id;
  } catch {
    // private mode / storage blocked: a fresh id per page load (still a valid phone id)
    return randomId();
  }
}

/** The phone's position now — a fresh GPS reading (high accuracy, never a cached one), or the reason it is not available. */
export function currentPosition(): Promise<{ ok: true; lat: number; lng: number; accuracy: number } | { ok: false; denied: boolean }> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) return resolve({ ok: false, denied: false });
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ ok: true, lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => resolve({ ok: false, denied: e.code === e.PERMISSION_DENIED }),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 25_000 },
    );
  });
}
