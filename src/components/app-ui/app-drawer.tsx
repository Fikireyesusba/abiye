"use client";
import { useEffect, useRef, useState, type ComponentType } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { ChevronRight, ExternalLink, LogOut, Menu, ShieldCheck, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/components/app-lang/app-lang";
import { AppLangSwitch } from "@/components/app-lang/app-lang";

export type DrawerRow = {
  href: string; label: string; icon: ComponentType<{ className?: string }>;
  badge?: number; dot?: boolean; external?: boolean; testId?: string;
};
export type DrawerPerson = {
  name: string; subtitle?: string | null; photoUrl: string | null;
  /** Not verified yet: the circle says "Verify" and opens the selfie + ID page. */
  verifyHref: string | null; detailsHref: string;
};

/**
 * Courier and Business apps: the ☰ button (top left) and the side menu it opens — the same pattern as the customer
 * app. Header: photo (or Verify), name, User ID and "Personal details"; then the app's sections, each in ONE place;
 * language and Sign out at the bottom. A red dot on ☰ when something in the menu is waiting.
 */
export function AppDrawer({ person, groups, amharic, signOut, label }: {
  person: DrawerPerson; groups: { title?: string; rows: DrawerRow[] }[]; amharic: boolean; signOut: () => Promise<void>; label: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(false);
  const pathname = usePathname();
  const [seen, setSeen] = useState(pathname);
  const panel = useRef<HTMLDivElement>(null);
  if (seen !== pathname) { setSeen(pathname); setOpen(false); } // close after navigating
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    panel.current?.querySelector<HTMLElement>("a, button")?.focus();
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [open, zoom]);
  const waiting = groups.some((g) => g.rows.some((r) => !!r.badge || r.dot));
  const initials = person.name.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "?";
  const isActive = (href: string) => (href.split("/").length <= 2 ? pathname === href : pathname === href || pathname.startsWith(`${href}/`));
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={t("Menu")} aria-haspopup="dialog" aria-expanded={open} aria-controls="app-menu"
        className="relative -ml-2 flex size-10 shrink-0 items-center justify-center rounded-full hover:bg-muted" data-testid="app-menu-open">
        <Menu className="size-6" aria-hidden />
        {waiting && <span className="absolute top-1.5 right-1.5 size-2.5 rounded-full bg-destructive ring-2 ring-background" data-testid="app-menu-dot" aria-hidden />}
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={label}>
          <button type="button" className="absolute inset-0 bg-black/40 animate-in fade-in" aria-label={t("Close")} onClick={() => setOpen(false)} />
          <div ref={panel} id="app-menu" data-testid="app-menu"
            className="absolute inset-y-0 left-0 flex w-[86%] max-w-sm flex-col overflow-y-auto rounded-r-2xl bg-background shadow-2xl animate-in slide-in-from-left">
            <div className="relative isolate shrink-0 overflow-hidden bg-sidebar px-5 pt-9 pb-6 text-sidebar-foreground">
              <span className="absolute inset-0 -z-10 bg-lines" aria-hidden />
              <span className="absolute -top-16 -right-12 -z-10 size-48 rounded-full bg-accent/30 blur-3xl" aria-hidden />
              <span className="absolute -bottom-20 -left-12 -z-10 size-44 rounded-full bg-primary/60 blur-3xl" aria-hidden />
              <button type="button" onClick={() => setOpen(false)} className="absolute top-3 right-3 rounded-full p-1.5 hover:bg-white/15" aria-label={t("Close")}>
                <X className="size-5" aria-hidden />
              </button>
              <div className="flex items-center gap-4">
                {person.verifyHref ? (
                  <Link href={person.verifyHref} aria-label={t("Verify your identity")} data-testid="app-verify"
                    className="flex size-16 shrink-0 flex-col items-center justify-center gap-0.5 rounded-full border-4 border-white/80 bg-white/90 text-primary hover:bg-white">
                    <ShieldCheck className="size-5" aria-hidden />
                    <span className="text-[11px] leading-none font-semibold">{t("Verify")}</span>
                  </Link>
                ) : (
                  person.photoUrl ? (
                    <button type="button" onClick={() => setZoom(true)} aria-label={t("Open profile picture")} data-testid="app-photo-open"
                      className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border-4 border-white/80 bg-white/90">
                      {/* eslint-disable-next-line @next/next/no-img-element -- the approved selfie (signed URL) */}
                      <img src={person.photoUrl} alt="" className="size-full object-cover" data-testid="app-photo" />
                    </button>
                  ) : (
                    <span className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border-4 border-white/80 bg-white/90 text-xl font-semibold text-primary" aria-hidden>
                      {initials}
                    </span>
                  )
                )}
                <div className="min-w-0">
                  <p className="truncate font-semibold" data-testid="app-menu-name">{person.name}</p>
                  {person.subtitle && <p className="truncate text-sm opacity-90">{person.subtitle}</p>}
                  <Link href={person.detailsHref} className="mt-0.5 inline-flex items-center gap-1 text-sm underline-offset-4 opacity-90 hover:underline" data-testid="app-menu-details">
                    {t("Personal details")} <ChevronRight className="size-4" aria-hidden />
                  </Link>
                </div>
              </div>
            </div>
            <nav aria-label={label} className="flex-1 space-y-1 px-3 py-3">
              {groups.map((g, gi) => (
                <div key={gi} className={cn(gi > 0 && "border-t pt-2")}>
                  {g.title && <p className="px-3 pt-1 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{g.title}</p>}
                  <ul>
                    {g.rows.map(({ href, label: l, icon: Icon, badge, dot, external, testId }) => {
                      const active = !external && isActive(href);
                      const cls = cn("flex min-h-12 items-center gap-3 rounded-xl px-3 text-[15px] hover:bg-muted", active && "bg-gradient-to-r from-primary/15 to-accent/10 font-semibold text-primary shadow-[inset_3px_0_0_var(--primary)]");
                      const inner = (
                        <>
                          <Icon className={cn("size-5 shrink-0", active ? "text-primary" : "text-muted-foreground")} />
                          <span className="min-w-0 flex-1 truncate">{l}</span>
                          {!!badge && <span className="min-w-6 rounded-full bg-destructive px-1.5 text-center text-xs leading-5 font-semibold text-white" data-testid={testId ? `${testId}-badge` : undefined}>{badge}</span>}
                          {dot && !badge && <span className="size-2.5 rounded-full bg-destructive" data-testid={testId ? `${testId}-dot` : undefined} aria-label={t("New")} />}
                          {external && <ExternalLink className="size-4 text-muted-foreground" aria-hidden />}
                        </>
                      );
                      return (
                        <li key={href}>
                          {external
                            ? <a href={href} target="_blank" rel="noopener" className={cls} data-testid={testId}>{inner}</a>
                            : <Link href={href} aria-current={active ? "page" : undefined} className={cls} data-testid={testId}>{inner}</Link>}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </nav>
            <div className="shrink-0 space-y-3 border-t px-6 py-4">
              {amharic && (
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">{t("Language")}</span>
                  <AppLangSwitch />
                </div>
              )}
              <form action={signOut}>
                <button type="submit" className="flex w-full items-center gap-3 rounded-xl py-2 text-[15px] text-destructive hover:underline" data-testid="app-sign-out">
                  <LogOut className="size-5" aria-hidden /> {t("Sign out")}
                </button>
              </form>
            </div>
          </div>
          {zoom && person.photoUrl && (
            <div className="fixed inset-0 z-[60] flex flex-col bg-black/95 animate-in fade-in" role="dialog" aria-modal="true" aria-label={t("Profile picture")} data-testid="app-photo-full">
              <div className="flex justify-end p-3">
                <button type="button" onClick={() => setZoom(false)} className="rounded-full p-2 text-white hover:bg-white/15" aria-label={t("Close")} data-testid="app-photo-close">
                  <X className="size-6" aria-hidden />
                </button>
              </div>
              <button type="button" className="flex min-h-0 flex-1 items-center justify-center p-4" onClick={() => setZoom(false)} aria-label={t("Close")}>
                {/* eslint-disable-next-line @next/next/no-img-element -- the approved selfie (signed URL) */}
                <img src={person.photoUrl} alt={person.name} className="max-h-full max-w-full rounded-xl object-contain" />
              </button>
            </div>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
