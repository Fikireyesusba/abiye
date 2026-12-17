"use client";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Volume2, VolumeX } from "lucide-react";
import { cn } from "@/lib/utils";

export interface HeroAd { id: string; kind: "image" | "gif" | "video"; src: string; title: string; href: string | null }

/** How long a picture or GIF stays before the next ad (videos play to the end). */
const SHOW_MS = 7000;

/**
 * The advertisements on the right of the home page's top banner (Admin → Advertisements).
 * Several ads take turns. Browsers only start videos by themselves when muted, so videos start muted and
 * the visitor turns the sound on with the speaker button. Pauses while the pointer is over it.
 */
export function HeroAds({ ads, labels }: { ads: HeroAd[]; labels: { ad: string; soundOn: string; soundOff: string; show: string } }) {
  const [i, setI] = useState(0);
  const [muted, setMuted] = useState(true);
  const [hover, setHover] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const ad = ads[i % ads.length];
  const many = ads.length > 1;
  const next = () => setI((n) => (n + 1) % ads.length);

  // Pictures and GIFs: next ad after a while (not while the pointer is over it).
  useEffect(() => {
    if (!many || ad.kind === "video" || hover) return;
    const t = setTimeout(() => setI((n) => (n + 1) % ads.length), SHOW_MS);
    return () => clearTimeout(t);
  }, [i, many, ad.kind, hover, ads.length]);

  useEffect(() => {
    const v = videoRef.current;
    if (v) v.muted = muted;
  }, [muted, i]);

  if (!ad) return null;
  const media = ad.kind === "video" ? (
    <video key={ad.id} ref={videoRef} src={ad.src} autoPlay muted={muted} playsInline loop={!many} preload="metadata"
      onEnded={many ? next : undefined} aria-label={ad.title} className="absolute inset-0 size-full object-contain" data-testid="hero-ad-video" />
  ) : (
    <Image key={ad.id} src={ad.src} alt={ad.title} fill unoptimized={ad.kind === "gif"} sizes="(min-width: 1024px) 400px, 100vw"
      className="object-contain" data-testid="hero-ad-image" />
  );
  const external = ad.href?.startsWith("https://");

  return (
    <aside aria-label={labels.ad} className="relative w-full max-w-md justify-self-center lg:max-w-none" data-testid="hero-ads"
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-black/30 shadow-xl ring-1 ring-white/15 sm:aspect-[4/5]" data-kind={ad.kind} data-testid="hero-ad">
        {ad.href ? (
          external
            ? <a href={ad.href} target="_blank" rel="noopener noreferrer sponsored" className="absolute inset-0" data-testid="hero-ad-link">{media}</a>
            : <Link href={ad.href} className="absolute inset-0" data-testid="hero-ad-link">{media}</Link>
        ) : media}
        <span className="pointer-events-none absolute top-2 left-2 rounded bg-black/55 px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-white uppercase">{labels.ad}</span>
        {ad.kind === "video" && (
          <button type="button" onClick={() => setMuted((m) => !m)} aria-pressed={!muted} aria-label={muted ? labels.soundOn : labels.soundOff} title={muted ? labels.soundOn : labels.soundOff}
            className="absolute right-2 bottom-2 grid size-10 place-items-center rounded-full bg-black/60 text-white hover:bg-black/75 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
            data-testid="hero-ad-sound" data-muted={muted}>
            {muted ? <VolumeX className="size-5" aria-hidden /> : <Volume2 className="size-5" aria-hidden />}
          </button>
        )}
      </div>
      {many && (
        <div className="mt-3 flex justify-center gap-2" data-testid="hero-ad-dots">
          {ads.map((a, n) => (
            <button key={a.id} type="button" onClick={() => setI(n)} aria-current={n === i % ads.length}
              aria-label={labels.show.replace("{n}", String(n + 1)).replace("{total}", String(ads.length))}
              className={cn("h-2 rounded-full transition-all", n === i % ads.length ? "w-6 bg-white" : "w-2 bg-white/40 hover:bg-white/70")} />
          ))}
        </div>
      )}
    </aside>
  );
}
