"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ContactItem {
  key: string;
  label: string;
  icon: React.ReactNode;
  /** Shown in the pop-up; without it the icon opens `href` straight away (Instagram, TikTok, Facebook). */
  value?: string;
  href?: string;
  action?: string;
  external?: boolean;
  copy?: boolean;
}

/**
 * Contact icons only (footer: small round icons; Contact page: `variant="tiles"`, big tiles with a label). Tapping one shows
 * a small card with the number / address and Call, Send email, Open map … and Copy.
 */
export function FooterContact({ items, labels, variant = "footer" }: { items: ContactItem[]; labels: { copy: string; copied: string; close: string }; variant?: "footer" | "tiles" }) {
  const [open, setOpen] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 56, caret: 22 });
  const box = useRef<HTMLDivElement>(null);
  const current = items.find((i) => i.key === open);
  const tiles = variant === "tiles";
  const toggle = (key: string, el: HTMLElement) => {
    setCopied(false);
    // The card sits under the tapped icon, kept inside the row (and the screen); the small arrow points at the icon.
    const b = box.current?.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (b) {
      const center = r.left - b.left + r.width / 2;
      const width = Math.min(320, window.innerWidth - 32);
      const left = Math.max(Math.min(center - width / 2, b.width - width), Math.min(0, b.width - width));
      setPos({ left, top: r.bottom - b.top + 12, caret: Math.min(Math.max(center - left, 16), width - 16) });
    }
    setOpen(open === key ? null : key);
  };

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  if (!items.length) return null;
  const btn = tiles
    ? "group flex w-full flex-col items-center justify-center gap-2 rounded-2xl border bg-card px-2 py-5 text-sm font-medium shadow-sm transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
    : "inline-flex size-11 items-center justify-center rounded-full bg-white/10 ring-1 ring-white/15 transition hover:-translate-y-0.5 hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none";
  return (
    <div ref={box} className="relative" data-testid="footer-contact">
      <ul className={tiles ? "grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6" : "flex flex-wrap gap-2.5"}>
        {items.map((i) => (
          <li key={i.key}>
            {i.value ? (
              <button type="button" aria-label={i.label} title={i.label} aria-expanded={open === i.key} aria-controls="footer-contact-card" data-key={i.key}
                onClick={(e) => toggle(i.key, e.currentTarget)}
                className={cn(btn, open === i.key && (tiles ? "border-primary bg-primary/5 text-primary ring-2 ring-primary/30" : "bg-[#d4a23c] text-[#1d1405] ring-[#d4a23c] hover:bg-[#d4a23c]"))}>
                {tiles ? <TileIcon active={open === i.key}>{i.icon}</TileIcon> : i.icon}
                {tiles && <span className="truncate">{i.label}</span>}
              </button>
            ) : (
              <a href={i.href} aria-label={i.label} title={i.label} data-key={i.key} className={btn} {...(i.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                {tiles ? <TileIcon>{i.icon}</TileIcon> : i.icon}
                {tiles && <span className="truncate">{i.label}</span>}
              </a>
            )}
          </li>
        ))}
      </ul>
      {current?.value && (
        <div id="footer-contact-card" role="dialog" aria-label={current.label} data-testid="footer-contact-card"
          className={cn("absolute z-30 w-[min(20rem,calc(100vw-2rem))] rounded-2xl bg-white p-4 text-[#10231a] shadow-2xl ring-1 ring-black/5 animate-in fade-in-0 zoom-in-95", tiles && "border")}
          style={{ left: pos.left, top: pos.top }} data-variant={variant}>
          <span aria-hidden className="absolute -top-1.5 size-3 -translate-x-1/2 rotate-45 bg-white" style={{ left: pos.caret }} />
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#0b4127]/10 text-[#0b4127]">{current.icon}</span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium tracking-wide text-[#10231a]/60 uppercase">{current.label}</p>
              <p className="mt-0.5 font-semibold break-words" data-testid="footer-contact-value">{current.value}</p>
            </div>
            <button type="button" onClick={() => setOpen(null)} aria-label={labels.close} className="-mt-1 -mr-1 rounded-full p-1.5 text-[#10231a]/50 hover:bg-black/5 hover:text-[#10231a]"><X className="size-4" /></button>
          </div>
          {(current.href || current.copy) && (
            <div className="mt-3 flex gap-2">
              {current.href && current.action && (
                <a href={current.href} {...(current.external ? { target: "_blank", rel: "noopener noreferrer" } : {})} data-testid="footer-contact-action"
                  className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0b4127] px-3 text-sm font-semibold text-white transition hover:bg-[#0f5a36]">
                  {current.action}{current.external && <ExternalLink className="size-3.5" aria-hidden />}
                </a>
              )}
              {current.copy && (
                <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(current.value!); setCopied(true); } catch { /* not allowed */ } }}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-black/10 px-3 text-sm font-medium transition hover:bg-black/5">
                  {copied ? <Check className="size-4 text-[#0b4127]" /> : <Copy className="size-4" />} {copied ? labels.copied : labels.copy}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function TileIcon({ children, active }: { children: React.ReactNode; active?: boolean }) {
  return (
    <span className={cn("flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary transition group-hover:scale-105 [&_svg]:size-6", active && "bg-primary text-primary-foreground")}>
      {children}
    </span>
  );
}
