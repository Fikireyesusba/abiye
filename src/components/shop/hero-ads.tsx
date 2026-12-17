"use client";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import { Volume2, VolumeX, X } from "lucide-react";

export interface HeroAd { id: string; kind: "image" | "gif" | "video"; src: string; title: string; href: string | null }

/** After a visitor closes an ad, the next one (by priority) appears this much later. */
export const AD_PAUSE_MS = 2 * 60 * 1000;
const KEY = "abiye.ads";
const EVENT = "abiye-ads";

/** What this visitor closed and until when no ad shows (kept in this browser only). */
interface Saved { closed: string[]; until: number }
function readSaved(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Saved | null;
    return v && Array.isArray(v.closed) && typeof v.until === "number" ? v : { closed: [], until: 0 };
  } catch {
    return { closed: [], until: 0 };
  }
}
function writeSaved(v: Saved) {
  try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode: only this page view */ }
  window.dispatchEvent(new Event(EVENT));
}

/** The visitor closed this ad: nothing for two minutes, then the next one by priority. */
function closeAd(adId: string, all: string[]) {
  const closed = [...readSaved().closed.filter((id) => all.includes(id) && id !== adId), adId];
  // Every ad was closed once: start again from priority 1.
  writeSaved({ closed: closed.length >= all.length ? [] : closed, until: Date.now() + AD_PAUSE_MS });
}

/**
 * The advertisement on the right of the home page's top banner (Admin → Advertisements).
 * Ads come in priority order (1 first; ads that ended are already left out by the database), and one shows at a time.
 * The visitor can close it: two minutes later the next ad by priority appears (after the last one, priority 1 again).
 * Browsers only start videos by themselves when muted, so videos start muted with a speaker button for sound.
 */
export function HeroAds({ ads, labels }: { ads: HeroAd[]; labels: { ad: string; close: string; soundOn: string; soundOff: string } }) {
  const [muted, setMuted] = useState(true);
  const videoRef = useRef<HTMLVideoElement>(null);
  const ids = ads.map((a) => a.id).join(",");

  // Which ad to show now ("" = none while waiting after a close). Re-checked when the wait is over.
  const subscribe = useCallback((cb: () => void) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Wake up when the wait after a close is over (re-armed after every change).
    const arm = () => {
      clearTimeout(timer);
      const wait = readSaved().until - Date.now();
      if (wait > 0) timer = setTimeout(cb, wait + 50);
    };
    const changed = () => { arm(); cb(); };
    arm();
    window.addEventListener(EVENT, changed);
    window.addEventListener("storage", changed);
    return () => { clearTimeout(timer); window.removeEventListener(EVENT, changed); window.removeEventListener("storage", changed); };
  }, []);
  const current = useSyncExternalStore(subscribe, () => {
    const saved = readSaved();
    if (saved.until > Date.now()) return "";
    const list = ids.split(",");
    return list.find((id) => !saved.closed.includes(id)) ?? list[0];
  }, () => ads[0]?.id ?? "");

  const ad = ads.find((a) => a.id === current);
  if (!ad) return null;

  const close = () => closeAd(ad.id, ids.split(","));

  const media = ad.kind === "video" ? (
    <video key={ad.id} ref={(el) => { videoRef.current = el; if (el) el.muted = muted; }} src={ad.src} autoPlay muted={muted} playsInline loop preload="metadata"
      aria-label={ad.title} className="absolute inset-0 size-full object-contain" data-testid="hero-ad-video" />
  ) : (
    <Image key={ad.id} src={ad.src} alt={ad.title} fill unoptimized={ad.kind === "gif"} sizes="(min-width: 1024px) 400px, 100vw"
      className="object-contain" data-testid="hero-ad-image" />
  );
  const external = ad.href?.startsWith("https://");

  return (
    <aside aria-label={labels.ad} className="relative w-full max-w-md justify-self-center lg:w-[400px] lg:max-w-none" data-testid="hero-ads" data-ad-id={ad.id}>
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-black/30 shadow-xl ring-1 ring-white/15 sm:aspect-[4/5]" data-kind={ad.kind} data-testid="hero-ad">
        {ad.href ? (
          external
            ? <a href={ad.href} target="_blank" rel="noopener noreferrer sponsored" className="absolute inset-0" data-testid="hero-ad-link">{media}</a>
            : <Link href={ad.href} className="absolute inset-0" data-testid="hero-ad-link">{media}</Link>
        ) : media}
        <span className="pointer-events-none absolute top-2 left-2 rounded bg-black/55 px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-white uppercase">{labels.ad}</span>
        <button type="button" onClick={close} aria-label={labels.close} title={labels.close}
          className="absolute top-2 right-2 grid size-8 place-items-center rounded-full bg-black/60 text-white hover:bg-black/80 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
          data-testid="hero-ad-close">
          <X className="size-4" aria-hidden />
        </button>
        {ad.kind === "video" && (
          <button type="button" onClick={() => { setMuted((m) => !m); if (videoRef.current) videoRef.current.muted = !muted; }} aria-pressed={!muted}
            aria-label={muted ? labels.soundOn : labels.soundOff} title={muted ? labels.soundOn : labels.soundOff}
            className="absolute right-2 bottom-2 grid size-10 place-items-center rounded-full bg-black/60 text-white hover:bg-black/75 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
            data-testid="hero-ad-sound" data-muted={muted}>
            {muted ? <VolumeX className="size-5" aria-hidden /> : <Volume2 className="size-5" aria-hidden />}
          </button>
        )}
      </div>
    </aside>
  );
}
