"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import type { Map as LeafletMap, LayerGroup } from "leaflet";
import { LocateFixed } from "lucide-react";
import { useT } from "@/components/app-lang/app-lang";

/** Navigation mode: the next stop (a shop) and, when known, the road route to it from the courier's last position. */
export type HomeNav = { name: string; lat: number; lng: number; route: [number, number][] | null };
export type HomeShop = { id: string; name: string; lat: number; lng: number; address: string | null; landmark: string | null; sells: boolean; pickup: boolean };

const ADDIS: [number, number] = [9.0108, 38.7613];
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const flag = () =>
  '<span style="display:flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:9999px;background:#dc2626;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.4)">'
  + '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l1-5h16l1 5"/><path d="M4 9v11h16V9"/><path d="M9 20v-6h6v6"/></svg></span>';
const pin = (color: string) =>
  `<span style="display:flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:9999px;background:${color};border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35)">`
  + '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l1-5h16l1 5"/><path d="M4 9v11h16V9"/><path d="M9 20v-6h6v6"/></svg></span>';

/**
 * Courier app Home: a full-width map with the shops (green = sells, blue = pick-up point) and, when the phone allows
 * it, the courier's own position with the ring distance around it. Asks for the location only when tapped
 * (or when the phone already allowed it). OpenStreetMap tiles. With `nav` (a job to collect or deliver) it shows only
 * that shop and the road route to it.
 */
export function CourierHomeMap({ shops, radiusKm, nav = null }: { shops: HomeShop[]; radiusKm: number; nav?: HomeNav | null }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const me = useRef<LayerGroup | null>(null);
  const [locating, setLocating] = useState(false);

  const showMe = useCallback((lat: number, lng: number, accuracy: number) => {
    void import("leaflet").then((L) => {
      if (!map.current) return;
      if (box.current) box.current.dataset.me = `${lat.toFixed(4)},${lng.toFixed(4)}`;
      me.current?.remove();
      me.current = L.layerGroup([
        ...(nav ? [] : [L.circle([lat, lng], { radius: radiusKm * 1000, color: "#16a34a", weight: 1, fillColor: "#16a34a", fillOpacity: 0.06, interactive: false })]),
        L.circle([lat, lng], { radius: Math.min(accuracy, 500), color: "#2563eb", weight: 0, fillOpacity: 0.12, interactive: false }),
        L.circleMarker([lat, lng], { radius: 8, color: "#fff", weight: 3, fillColor: "#2563eb", fillOpacity: 1 }).bindTooltip(t("You are here")),
      ]).addTo(map.current);
      if (nav) map.current.fitBounds(L.latLngBounds([[lat, lng], [nav.lat, nav.lng]]), { padding: [50, 50], maxZoom: 16 });
      else map.current.setView([lat, lng], 13);
    });
  }, [radiusKm, t, nav]);

  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setLocating(false); showMe(p.coords.latitude, p.coords.longitude, p.coords.accuracy); },
      () => setLocating(false),
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 20_000 },
    );
  }, [showMe]);

  useEffect(() => {
    let cancelled = false;
    let layer: LayerGroup | null = null;
    void import("leaflet").then((L) => {
      if (cancelled || !box.current) return;
      if (!map.current) {
        map.current = L.map(box.current, { zoomControl: false, attributionControl: true }).setView(ADDIS, 12);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap" }).addTo(map.current);
        L.control.zoom({ position: "topright" }).addTo(map.current);
      }
      layer = L.layerGroup().addTo(map.current);
      if (nav) {
        if (nav.route) L.polyline(nav.route, { color: "#2563eb", weight: 6, opacity: 0.85 }).addTo(layer);
        L.marker([nav.lat, nav.lng], { icon: L.divIcon({ className: "", html: flag(), iconSize: [34, 34], iconAnchor: [17, 17] }), title: nav.name })
          .bindTooltip(esc(nav.name), { permanent: true, direction: "top", offset: [0, -18] }).addTo(layer);
        const pts: [number, number][] = nav.route?.length ? nav.route : [[nav.lat, nav.lng]];
        if (!me.current) map.current.fitBounds(L.latLngBounds(pts), { padding: [50, 50], maxZoom: 16 });
        return;
      }
      for (const s of shops) {
        L.marker([s.lat, s.lng], { icon: L.divIcon({ className: "", html: pin(s.sells ? "#16a34a" : "#2563eb"), iconSize: [26, 26], iconAnchor: [13, 13] }), title: s.name })
          .bindPopup(`<strong>${esc(s.name)}</strong>${s.address ? `<br>${esc(s.address)}` : ""}${s.landmark ? `<br><span style="color:#6b7280">${esc(s.landmark)}</span>` : ""}`)
          .addTo(layer);
      }
      if (!me.current && shops.length) map.current.fitBounds(L.latLngBounds(shops.map((s) => [s.lat, s.lng] as [number, number])), { padding: [40, 40], maxZoom: 14 });
    });
    return () => { cancelled = true; layer?.remove(); };
  }, [shops, nav]);

  // Going online (Start work) reads the phone's position: show it at once.
  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent<{ lat: number; lng: number; accuracy: number }>).detail; if (d) showMe(d.lat, d.lng, d.accuracy); };
    window.addEventListener("courier:position", on);
    return () => window.removeEventListener("courier:position", on);
  }, [showMe]);

  // Already allowed on this phone: show where the courier is straight away (no prompt).
  useEffect(() => {
    void navigator.permissions?.query({ name: "geolocation" }).then((r) => { if (r.state === "granted") locate(); }, () => null);
  }, [locate]);

  useEffect(() => () => { map.current?.remove(); map.current = null; }, []);

  return (
    <div className="relative isolate">
      <div ref={box} className="z-0 h-[52dvh] min-h-72 w-full bg-muted" data-testid="courier-home-map" data-nav={nav ? "on" : undefined} role="region" aria-label={t("Map of nearby shops")} />
      <button type="button" onClick={locate} aria-label={t("Show my location")} data-testid="locate-me"
        className="absolute bottom-10 right-3 z-[500] flex size-11 items-center justify-center rounded-full bg-background shadow-lg ring-1 ring-black/5 active:scale-95">
        <LocateFixed className={`size-5 ${locating ? "animate-pulse text-primary" : ""}`} aria-hidden />
      </button>
      {!nav && <div className="absolute top-3 left-3 z-[500] flex gap-2 rounded-full bg-background/95 px-3 py-1.5 text-xs shadow ring-1 ring-black/5" data-testid="map-legend">
        <span className="flex items-center gap-1"><span className="size-2.5 rounded-full bg-[#16a34a]" />{t("Sells")}</span>
        <span className="flex items-center gap-1"><span className="size-2.5 rounded-full bg-[#2563eb]" />{t("Pick-up point")}</span>
      </div>}
    </div>
  );
}
