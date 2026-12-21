"use client";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import "leaflet/dist/leaflet.css";
import type { Map as LeafletMap } from "leaflet";

export type MapCourier = { id: string; name: string; memberId: string; lat: number; lng: number; fresh: boolean; active: number; at: string; accuracy: number | null };
export type MapShop = { id: string; name: string; lat: number; lng: number; label: string | null };

const ADDIS: [number, number] = [9.0108, 38.7613];
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Admin → Couriers → Map: couriers on duty at their last location (green = free and fresh, orange = on a delivery,
 * grey = location older than the setting) and the shops' saved locations (blue squares). OpenStreetMap tiles.
 * The page refreshes itself every 30 seconds.
 */
export function CourierMap({ couriers, shops, refreshSeconds = 30 }: { couriers: MapCourier[]; shops: MapShop[]; refreshSeconds?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const fitted = useRef(false);
  const router = useRouter();

  useEffect(() => {
    const t = setInterval(() => router.refresh(), refreshSeconds * 1000);
    return () => clearInterval(t);
  }, [router, refreshSeconds]);

  useEffect(() => {
    let cancelled = false;
    let layer: import("leaflet").LayerGroup | null = null;
    void import("leaflet").then((L) => {
      if (cancelled || !box.current) return;
      if (!map.current) {
        map.current = L.map(box.current, { zoomControl: true, attributionControl: true }).setView(ADDIS, 12);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19, attribution: "&copy; OpenStreetMap contributors",
        }).addTo(map.current);
      }
      layer = L.layerGroup().addTo(map.current);
      const points: [number, number][] = [];
      for (const s of shops) {
        points.push([s.lat, s.lng]);
        L.marker([s.lat, s.lng], {
          icon: L.divIcon({ className: "", html: '<span style="display:block;width:14px;height:14px;background:#2563eb;border:2px solid #fff;border-radius:3px;box-shadow:0 0 0 1px #1e3a8a"></span>', iconSize: [14, 14], iconAnchor: [7, 7] }),
          title: s.name,
        }).bindPopup(`<strong>${esc(s.name)}</strong>${s.label ? `<br>${esc(s.label)}` : ""}`).addTo(layer);
      }
      for (const c of couriers) {
        points.push([c.lat, c.lng]);
        const color = !c.fresh ? "#9ca3af" : c.active > 0 ? "#f59e0b" : "#16a34a";
        L.circleMarker([c.lat, c.lng], { radius: 9, color: "#fff", weight: 2, fillColor: color, fillOpacity: 1 })
          .bindTooltip(esc(c.name), { permanent: true, direction: "top", offset: [0, -8], className: "text-xs" })
          .bindPopup(`<strong>${esc(c.name)}</strong> · ${esc(c.memberId)}<br>${c.active > 0 ? `${c.active} delivery(ies) now` : "free"}<br>`
            + `${c.fresh ? "Location" : "Old location"}: ${esc(new Date(c.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }))}`
            + `${c.accuracy != null ? ` (±${c.accuracy} m)` : ""}`)
          .addTo(layer);
      }
      if (!fitted.current && points.length) {
        fitted.current = true;
        if (points.length === 1) map.current.setView(points[0], 15);
        else map.current.fitBounds(L.latLngBounds(points), { padding: [30, 30], maxZoom: 16 });
      }
    });
    return () => { cancelled = true; layer?.remove(); };
  }, [couriers, shops]);

  useEffect(() => () => { map.current?.remove(); map.current = null; }, []);

  return <div ref={box} className="z-0 h-[60vh] min-h-80 w-full overflow-hidden rounded-xl border" data-testid="courier-map" role="region" aria-label="Map of couriers and shops" />;
}
