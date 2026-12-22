"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Briefcase, House, LogOut, Menu, Headset, History, Info, Mail, Megaphone, Newspaper, Settings, ShieldCheck, ShoppingBag, UserRound, Wallet, X, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { signOutCustomer } from "@/lib/account/actions";
import { useCartCount } from "@/lib/cart/store";
import { cn } from "@/lib/utils";
import { CustomerLanguageSwitch } from "./language-switch";

export function CartButton() {
  const count = useCartCount();
  const t = useTranslations("header");
  return (
    <Button variant="ghost" asChild className="relative h-9 gap-1.5 px-2">
      <Link href="/cart" aria-label={t("cartLabel", { count })} data-testid="cart-button">
        <ShoppingBag className="size-5" />
        <span className="text-sm font-medium" aria-hidden="true">{t("cartText")}</span>
        {count > 0 && (
          <span className="absolute -top-1 left-5 flex min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[11px] font-semibold text-accent-foreground tabular-nums">
            {count > 99 ? "99+" : count}
          </span>
        )}
      </Link>
    </Button>
  );
}

export interface DrawerViewer { name: string; email: string; ticketsUnread?: number; verify?: boolean; photoUrl?: string | null }

/**
 * Menu icon (☰, top left) → full-height side menu: a header with the customer's name and User ID, then
 * (name + User ID number, Personal details link under it) · Home · My account (Wallet, Discounts, Orders) · Settings · Contact (Help & support, Contact,
 * About us) · Terms & Agreement · Language. Signed-out visitors get Sign in / Create account.
 */
/** Which customer services are switched on (Admin → Manage services); a switched-off one is not shown. */
export type DrawerServices = { wallet: boolean; signup: boolean; amharic?: boolean };

/**
 * Signed-out visitors: no side menu — Home, About us and Contact sit in the top bar (Knowledge base is in the footer only)
 * (a scrolling row under it on phones). Highlights the current page.
 */
export function VisitorNav({ className }: { className?: string }) {
  const t = useTranslations("drawer");
  const pathname = usePathname();
  const links = [
    { href: "/", label: t("home"), icon: House },
    { href: "/news", label: t("news"), icon: Newspaper },
    { href: "/careers", label: t("careers"), icon: Briefcase },
    { href: "/about", label: t("about"), icon: Info },
    { href: "/contact", label: t("contact"), icon: Mail },
  ];
  // A segmented control: a soft track, the current page as a raised white pill in the brand colour.
  // Phones: the full width in five equal parts (icon above the label); laptops: icon beside the label.
  return (
    <nav aria-label={t("siteNav")} className={className} data-testid="visitor-nav">
      <ul className="grid grid-cols-5 gap-1 rounded-2xl border border-border/60 bg-muted/60 p-1 shadow-inner shadow-black/[0.03] lg:flex lg:w-max lg:rounded-full">
        {links.map((l) => {
          const active = l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
          const Icon = l.icon;
          return (
            <li key={l.href} className="min-w-0">
              <Link href={l.href} aria-current={active ? "page" : undefined}
                className={cn(
                  "group flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-xs leading-tight font-medium whitespace-nowrap transition-all duration-200 outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                  "sm:flex-row sm:gap-1.5 sm:px-3 sm:py-2 sm:text-sm lg:rounded-full lg:px-4",
                  active
                    ? "bg-card text-primary shadow-sm ring-1 ring-border/70"
                    : "text-muted-foreground hover:bg-card/60 hover:text-foreground",
                )}>
                <Icon className={cn("size-[18px] shrink-0 transition-transform duration-200 sm:size-4", active ? "text-primary" : "group-hover:scale-110")} aria-hidden strokeWidth={active ? 2.25 : 1.9} />
                <span className="max-w-full truncate">{l.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function AccountMenu({ viewer, services }: { viewer: DrawerViewer | null; services: DrawerServices }) {
  const t = useTranslations("drawer");
  const ta = useTranslations("account");
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const panel = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(pathname);
  if (seen !== pathname) { setSeen(pathname); setOpen(false); } // close after navigating
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    panel.current?.querySelector<HTMLElement>("a, button")?.focus();
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [open]);
  // Home (the main page with the categories) sits at the top.
  const home = { href: "/", label: t("home"), icon: House };
  const groups: { title?: string; id: string; rows: { href: string; label: string; icon: typeof House }[] }[] = viewer
    ? [
        { id: "top", rows: [home] }, // Personal details is the link under the name
        { id: "account", title: t("myAccount"), rows: [
          ...(services.wallet ? [{ href: "/account/wallet", label: t("balance"), icon: Wallet }] : []),
          { href: "/account/offers", label: t("offers"), icon: Megaphone },
          { href: "/account/orders", label: t("orders"), icon: History },
        ] },
        // Contact, About us, Terms and Privacy live inside Help & support; Sign out only at the bottom.
        { id: "more", rows: [
          { href: "/support", label: t("support"), icon: Headset },
          { href: "/account/settings", label: t("settings"), icon: Settings },
        ] },
      ]
    : [{ id: "top", rows: [home, { href: "/news", label: t("news"), icon: Newspaper }, { href: "/careers", label: t("careers"), icon: Briefcase }, { href: "/about", label: t("about"), icon: Info }, { href: "/contact", label: t("contact"), icon: Mail }] }];
  const initials = (viewer?.name || viewer?.email || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  return (
    <>
      <Button variant="ghost" size="icon" aria-label={ta("accountLink")} aria-haspopup="dialog" aria-expanded={open} aria-controls="account-menu"
        onClick={() => setOpen(true)} className="relative -ml-2">
        <Menu className="size-6" />
        {!!viewer?.ticketsUnread && <span className="absolute top-1.5 right-1.5 size-2.5 rounded-full bg-destructive ring-2 ring-background" data-testid="menu-ticket-dot" aria-hidden />}
      </Button>
      {open && createPortal(
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={ta("accountLink")}>
          <button type="button" className="absolute inset-0 bg-black/40 animate-in fade-in" aria-label={t("close")} onClick={() => setOpen(false)} />
          <div ref={panel} id="account-menu" className="absolute inset-y-0 left-0 flex w-[86%] max-w-sm flex-col overflow-y-auto rounded-r-2xl bg-background shadow-2xl animate-in slide-in-from-left">
            <div className="relative isolate overflow-hidden bg-sidebar px-5 pt-9 pb-6 text-sidebar-foreground">
              <span className="absolute inset-0 -z-10 bg-lines" aria-hidden />
              <span className="absolute -top-16 -right-12 -z-10 size-48 rounded-full bg-accent/30 blur-3xl" aria-hidden />
              <span className="absolute -bottom-20 -left-12 -z-10 size-44 rounded-full bg-primary/60 blur-3xl" aria-hidden />
              <button type="button" onClick={() => setOpen(false)} className="absolute top-3 right-3 rounded-full p-1.5 hover:bg-white/15" aria-label={t("close")}>
                <X className="size-5" aria-hidden />
              </button>
              <div className="flex items-center gap-4">
                {viewer?.verify ? (
                  // Not verified yet: the profile circle itself says "Verify" and opens the selfie + ID page (gone once approved).
                  <Link href="/account/verification" onClick={() => setOpen(false)} aria-label={t("verifyIdentity")} data-testid="drawer-verify"
                    className="flex size-16 shrink-0 flex-col items-center justify-center gap-0.5 rounded-full border-4 border-white/80 bg-white/90 text-primary hover:bg-white">
                    <ShieldCheck className="size-5" aria-hidden />
                    <span className="text-[11px] leading-none font-semibold">{t("verify")}</span>
                  </Link>
                ) : (
                  <span className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border-4 border-white/80 bg-white/90 text-xl font-semibold text-primary" aria-hidden>
                    {/* The approved selfie (identity check) is the profile photo. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {viewer?.photoUrl ? <img src={viewer.photoUrl} alt="" className="size-full object-cover" data-testid="drawer-photo" /> : viewer ? initials : <UserRound className="size-8" />}
                  </span>
                )}
                {viewer ? (
                  <div className="min-w-0">
                    {/* Name; under it the link to Personal details (the User ID is shown there). */}
                    <p className="truncate font-semibold" data-testid="drawer-name">{viewer.name || viewer.email}</p>
                    <Link href="/account/details" onClick={() => setOpen(false)} className="mt-0.5 inline-flex items-center gap-1 text-sm underline-offset-4 opacity-90 hover:underline" data-testid="drawer-details">
                      {t("personalDetails")} <ChevronRight className="size-4" aria-hidden />
                    </Link>
                  </div>
                ) : (
                  <div className="min-w-0 space-y-2">
                    <p className="text-sm opacity-90">{t("signInPrompt")}</p>
                    <div className="flex gap-2">
                      <Link href="/account/login" onClick={() => setOpen(false)} className="rounded-md bg-white px-3 py-1.5 text-sm font-medium text-primary">{ta("signIn")}</Link>
                      {services.signup && <Link href="/account/signup" onClick={() => setOpen(false)} className="rounded-md border border-white/70 px-3 py-1.5 text-sm font-medium">{ta("signUp")}</Link>}
                    </div>
                  </div>
                )}
              </div>
            </div>
            <nav aria-label={ta("accountLink")} className="flex-1 space-y-1 px-3 py-3">
              {groups.map((g, gi) => (
                <div key={g.id} className={cn(gi > 0 && "border-t pt-2")} data-testid={`drawer-group-${g.id}`}>
                  {g.title && <p className="px-3 pt-1 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{g.title}</p>}
                  {g.rows.map((r) => {
                    const active = r.href === "/" ? pathname === "/" : pathname === r.href || pathname.startsWith(`${r.href}/`);
                    return (
                      <Link key={r.href} href={r.href} onClick={() => setOpen(false)} aria-current={active ? "page" : undefined}
                        className={cn("flex min-h-12 items-center gap-3 rounded-xl px-3 text-[15px] hover:bg-muted", active && "bg-gradient-to-r from-primary/15 to-accent/10 font-semibold text-primary shadow-[inset_3px_0_0_var(--primary)]")}>
                        <r.icon className={cn("size-5 shrink-0", active ? "text-primary" : "text-muted-foreground")} aria-hidden />
                        <span className="min-w-0 flex-1 truncate">{r.label}</span>
                        {r.href === "/support" && !!viewer?.ticketsUnread && (
                          <span className="min-w-6 rounded-full bg-destructive px-1.5 text-center text-xs leading-5 font-semibold text-white" data-testid="support-unread">{viewer.ticketsUnread}</span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              ))}
            </nav>
            {(services.amharic || viewer) && (
              <div className="space-y-3 border-t px-6 py-4">
                {services.amharic && <CustomerLanguageSwitch className="text-sm" />}
                {viewer && (
                  <form action={signOutCustomer}>
                    <button type="submit" className="flex w-full items-center gap-3 rounded-xl py-2 text-[15px] text-destructive hover:underline" data-testid="drawer-sign-out">
                      <LogOut className="size-5" aria-hidden /> {ta("signOut")}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
