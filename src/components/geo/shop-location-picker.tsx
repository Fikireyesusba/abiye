"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Crosshair, MapPin, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PlaceResult, SaveResult } from "@/lib/geo/location-actions";

export type ShopLocationText = {
  title: string; help?: string; none: string; search: string; searchButton: string; useGps: string; locating: string;
  gpsDenied: string; gpsMissing: string; here: string; save: string; saving: string; saved: string; change: string; cancel: string;
  openMap: string; noResults: string;
};
type Point = { lat: number; lng: number; label?: string };

const mapLink = (p: { lat: number; lng: number }) => `https://www.google.com/maps/search/?api=1&query=${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

/**
 * The shop's fixed location (couriers are rung by their distance to it): search the address or use the phone's
 * location, check it on the map, save. Never tracked — saved once, changed only when the shop moves.
 */
export function ShopLocationPicker({ current, search, save, text, canEdit = true }: {
  current: { lat: number; lng: number; label?: string | null } | null;
  search: (q: string) => Promise<PlaceResult>;
  save: (p: Point) => Promise<SaveResult>;
  text: ShopLocationText;
  canEdit?: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(!current);
  const [q, setQ] = useState("");
  const [places, setPlaces] = useState<Point[] | null>(null);
  const [pick, setPick] = useState<Point | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [locating, setLocating] = useState(false);

  const find = () => start(async () => {
    setError(null); setPick(null);
    const r = await search(q);
    if (!r.ok) { setPlaces(null); return setError(r.error); }
    setPlaces(r.places);
  });

  const gps = () => {
    setError(null); setPlaces(null);
    if (!("geolocation" in navigator)) return setError(text.gpsMissing);
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => { setLocating(false); setPick({ lat: pos.coords.latitude, lng: pos.coords.longitude }); },
      (e) => { setLocating(false); setError(e.code === e.PERMISSION_DENIED ? text.gpsDenied : text.gpsMissing); },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  };

  const keep = () => pick && start(async () => {
    setError(null);
    const r = await save(pick);
    if (!r.ok) return setError(r.error);
    setDone(text.saved); setEditing(false); setPick(null); setPlaces(null);
    router.refresh();
  });

  return (
    <section className="space-y-3 rounded-xl border bg-card p-4 text-sm" data-testid="shop-location">
      <div className="flex items-start gap-2">
        <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="font-medium">{text.title}</h2>
          {text.help && <p className="text-xs text-muted-foreground">{text.help}</p>}
        </div>
      </div>
      {current && !editing && (
        <div className="space-y-1" data-testid="shop-location-saved">
          <p>{current.label || `${current.lat.toFixed(5)}, ${current.lng.toFixed(5)}`}</p>
          <p className="flex flex-wrap gap-3 text-xs">
            <a href={mapLink(current)} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{text.openMap}</a>
            {canEdit && <button type="button" onClick={() => { setEditing(true); setDone(null); }} className="text-primary hover:underline" data-testid="shop-location-change">{text.change}</button>}
          </p>
          {done && <p role="status" className="text-xs text-success" data-testid="shop-location-done">{done}</p>}
        </div>
      )}
      {!current && !editing && <p className="text-muted-foreground">{text.none}</p>}
      {editing && canEdit && (
        <div className="space-y-3">
          <form onSubmit={(e) => { e.preventDefault(); find(); }} className="flex gap-2" role="search">
            <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={120} placeholder={text.search} aria-label={text.search}
              className="h-10 min-w-0 flex-1 rounded-md border bg-background px-3" data-testid="shop-location-search" />
            <Button type="submit" variant="outline" disabled={pending || q.trim().length < 3} data-testid="shop-location-find"><Search /> {text.searchButton}</Button>
          </form>
          <Button type="button" variant="outline" className="w-full" onClick={gps} disabled={locating} data-testid="shop-location-gps">
            <Crosshair /> {locating ? text.locating : text.useGps}
          </Button>
          {places && (places.length === 0 ? <p className="text-muted-foreground" data-testid="shop-location-none">{text.noResults}</p> : (
            <ul className="divide-y rounded-lg border" data-testid="shop-location-results">
              {places.map((p, i) => (
                <li key={i}>
                  <button type="button" onClick={() => setPick(p)} data-testid="shop-location-result"
                    className={`w-full px-3 py-2 text-left hover:bg-secondary ${pick === p ? "bg-primary/10 font-medium" : ""}`}>{p.label}</button>
                </li>
              ))}
            </ul>
          ))}
          {pick && (
            <div className="space-y-2 rounded-lg border border-primary/40 bg-primary/5 p-3" data-testid="shop-location-pick">
              <p>{pick.label || text.here} <span className="font-mono text-xs text-muted-foreground">({pick.lat.toFixed(5)}, {pick.lng.toFixed(5)})</span></p>
              <a href={mapLink(pick)} target="_blank" rel="noopener noreferrer" className="text-xs text-primary hover:underline">{text.openMap}</a>
              <Button type="button" className="w-full" onClick={keep} disabled={pending} data-testid="shop-location-save">{pending ? text.saving : text.save}</Button>
            </div>
          )}
          {current && <button type="button" onClick={() => { setEditing(false); setPick(null); setPlaces(null); setError(null); }} className="text-xs text-primary hover:underline">{text.cancel}</button>}
        </div>
      )}
      {error && <p role="alert" className="text-destructive" data-testid="shop-location-error">{error}</p>}
    </section>
  );
}
