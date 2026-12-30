"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ChevronDown,
  Landmark,
  Inbox,
  Receipt,
  BadgeCheck, ClipboardList, Smartphone, KeyRound, ToggleRight, Ticket, Power, LifeBuoy, UserCheck, Truck, Building2, Activity, FileText, Star, LineChart, DatabaseBackup, MonitorSmartphone, FileSpreadsheet, ScrollText, Target, BookOpen, Volume2,
  AlertTriangle, GitPullRequest, ListChecks, ListOrdered, MessagesSquare, PlusCircle, CalendarDays, ShieldCheck, Wrench,
  BarChart3, Bell, Boxes, ShieldAlert, Wallet, Clock, History, Megaphone, CreditCard, FolderTree, LayoutDashboard, Menu, Package, Settings, ShoppingCart, UserCog, Users, UsersRound, BookUser } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CountBadge, badgeTotal, useAdminBadges } from "./admin-badges";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger, SheetClose } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  "/admin": LayoutDashboard,
  "/service": LayoutDashboard,
  "/service/new": PlusCircle,
  "/service/calendar": CalendarDays,
  "/service/incidents": AlertTriangle,
  "/service/requests": ClipboardList,
  "/service/changes": GitPullRequest,
  "/service/approvals": ListChecks,
  "/admin/service": LifeBuoy,
  "/admin/orders": ShoppingCart,
  "/admin/payments": CreditCard,
  "/admin/wallet": Wallet,
  "/admin/products": Package,
  "/admin/categories": FolderTree,
  "/admin/inventory": Boxes,
  "/admin/customers": Users,
  "/admin/staff": UserCog,
  "/admin/team": UsersRound,
  "/admin/chat": MessagesSquare,
  "/service/chat": MessagesSquare,
  "/service/chat/directory": BookUser,
  "/admin/app-users/customers": Users,
  "/admin/app-users/couriers": Truck,
  "/admin/app-users/shop-users": Smartphone,
  "/admin/marketplace": Receipt,
  "/admin/vehicles": Truck,
  "/admin/permissions": KeyRound,
  "/admin/notifications": Bell,
  "/admin/settings": Settings,
  "/admin/services": ToggleRight,
  "/admin/app-sounds": Volume2,
  "/admin/follow-up": Clock,
  "/admin/promotions": Megaphone,
  "/admin/analytics": BarChart3,
  "/admin/activity": History,
  "/admin/security": ShieldAlert,
  "/service/customer": LifeBuoy,
  "/service/internal": Ticket,
  "/admin/product-approvals": BadgeCheck,
  "/admin/duty": Power,
  "/admin/users": MonitorSmartphone,
  "/admin/exports": FileSpreadsheet,
  "/admin/terms": ScrollText,
  "/admin/knowledge-base": BookOpen,
  "/admin/performance": Target,
  "/admin/approvals": UserCheck,
  "/admin/applications": ClipboardList,
  "/admin/couriers": Truck,
  "/admin/partners": Building2,
  "/admin/finance": Landmark,
  "/service/queues/l1": Inbox,
  "/service/queues/l2": Wrench,
  "/service/queues/l3": ShieldCheck,
  "/service/queues/hr": Users,
  "/service/queues/finance": Landmark,
  "/service/queues/members": UserCog,
  "/service/queues/priorities": ListOrdered,
  "/admin/delivery-monitor": Activity,
  "/admin/documents": FileText,
  "/admin/reviews": Star,
  "/admin/reports": LineChart,
  "/admin/data": DatabaseBackup,
};

const COLLAPSED_KEY = "abiye-admin-menu-collapsed";

export interface NavItem {
  href: string;
  label: string;
  /** Menu heading this entry sits under ("" = no heading). */
  group?: string;
}

const BADGE_LABEL: Record<string, string> = {
  "/admin/applications": "new shop / courier applications",
  "/admin/promotions": "shop promotions waiting for approval",
  "/admin/identity": "identity checks waiting for review",
  "/admin/payments": "payments waiting for verification",
  "/admin/wallet": "top-ups waiting for verification",
  "/admin/orders": "paid orders waiting to be processed",
  "/admin/notifications": "failed Telegram notifications",
  "/admin/security": "high-risk emails to review",
  "/service/customer": "open support tickets",
  "/service/chat": "unread team chat messages",
  "/admin/chat": "unread team chat messages",
  "/admin/inventory": "products low or out of stock",
  "/admin/reviews": "reviews waiting for approval",
  "/admin/approvals": "new accounts waiting for approval",
  "/admin/couriers": "paid orders without a courier",
  "/admin/delivery-monitor": "late or locked deliveries",
  "/admin/documents": "documents / licences / insurance expiring",
  "/admin/app-users/shop-users": "shop users not linked to a shop",
  "/service/internal": "internal requests needing you (new answers, engineering queue, approvals)",
  "/admin/product-approvals": "shop products, changes or photos waiting for approval",
  "/service/queues": "tickets waiting in your queues",
  "/service/queues/l1": "open tickets in L1", "/service/queues/l2": "open tickets in L2", "/service/queues/l3": "open tickets in L3",
  "/service/queues/hr": "open tickets in HR", "/service/queues/finance": "open tickets in Finance",
};
export { BADGE_LABEL };

function Links({ items, onNavigate }: { items: NavItem[]; onNavigate?: boolean }) {
  const pathname = usePathname();
  const badges = useAdminBadges();
  // Consecutive entries of the same group share one heading; a heading only shows when the person sees something in it.
  const groups: { name: string; items: NavItem[] }[] = [];
  for (const item of items) {
    const name = item.group ?? "";
    if (groups.at(-1)?.name === name) groups.at(-1)!.items.push(item);
    else groups.push({ name, items: [item] });
  }
  // Related sections sit under one heading; a heading can be folded away (remembered in this browser only).
  // The group with the open page always stays open.
  const [collapsed, setCollapsed] = useState<string[]>([]);
  useEffect(() => {
    try {
      const v = JSON.parse(window.localStorage.getItem(COLLAPSED_KEY) ?? "[]");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this browser after hydration
      if (Array.isArray(v)) setCollapsed(v.filter((x) => typeof x === "string"));
    } catch { /* storage blocked: everything open */ }
  }, []);
  const toggle = (name: string) => setCollapsed((c) => {
    const next = c.includes(name) ? c.filter((x) => x !== name) : [...c, name];
    try { window.localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next)); } catch { /* ignore */ }
    return next;
  });
  const matches = (href: string) => (href === "/admin" || href === "/service" ? pathname === href : pathname.startsWith(href));
  // The longest matching menu entry wins (Directory inside Team chat lights up Directory only).
  const allHrefs = groups.flatMap((g) => g.items.map((i) => i.href));
  const isActive = (href: string) => matches(href) && !allHrefs.some((h) => h !== href && h.startsWith(href) && matches(h));
  return (
    <div className="space-y-3">
      {groups.map((g) => {
        const hasActive = g.items.some((i) => isActive(i.href));
        const closed = !!g.name && !hasActive && collapsed.includes(g.name);
        const waiting = g.items.reduce((s, i) => s + (badges[i.href as keyof typeof badges] ?? 0), 0);
        return (
        <div key={g.name || "top"} role="group" aria-label={g.name || undefined} data-nav-group={g.name || undefined}>
          {g.name && (
            <button type="button" onClick={() => toggle(g.name)} aria-expanded={!closed} data-nav-heading={g.name}
              className="mb-1 flex w-full items-center gap-1 rounded px-3 py-0.5 text-left text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/50 hover:text-sidebar-foreground/80">
              <span className="flex-1">{g.name}</span>
              {closed && <CountBadge count={waiting} label={`${waiting} waiting for action in ${g.name}`} className="min-w-4 px-1 text-[10px] leading-4" />}
              <ChevronDown className={cn("size-3 transition-transform", closed && "-rotate-90")} aria-hidden />
            </button>
          )}
          {!closed && <ul className="space-y-1">
      {g.items.map((item) => {
        const Icon = ICONS[item.href] ?? LayoutDashboard;
        const active = isActive(item.href);
        const n = badges[item.href as keyof typeof badges] ?? 0;
        const why = `${n} ${BADGE_LABEL[item.href] ?? "waiting"} — action needed`;
        const link = (
          <Link
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-3 rounded-md border-l-4 px-3 py-2 text-sm transition-colors",
              n > 0 ? "border-amber-400 bg-amber-400/10" : "border-transparent",
              active ? "bg-gradient-to-r from-primary/70 to-sidebar-accent font-medium text-white shadow-sm" : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-white",
            )}
            title={n > 0 ? why : undefined}
            data-action-needed={n > 0 ? "true" : undefined}
          >
            <Icon className="size-4" />
            <span className="flex-1">{item.label}</span>
            <CountBadge count={n} label={why} tone={item.href === "/admin/security" ? "red" : "yellow"} />
          </Link>
        );
        return <li key={item.href}>{onNavigate ? <SheetClose asChild>{link}</SheetClose> : link}</li>;
      })}
          </ul>}
        </div>
        );
      })}
    </div>
  );
}

export type ShellBrand = { name: string; home: string; letter: string };
const ADMIN_BRAND: ShellBrand = { name: "Abiye Admin", home: "/admin", letter: "A" };

export function AdminSidebar({ items, brand = ADMIN_BRAND }: { items: NavItem[]; brand?: ShellBrand }) {
  return (
    <aside className="relative hidden w-60 shrink-0 overflow-hidden bg-sidebar text-sidebar-foreground lg:block print:hidden">
      {/* Same soft light and lines as the website banner and the app menus. */}
      <div aria-hidden className="pointer-events-none fixed top-0 left-0 h-screen w-60 bg-lines opacity-40" />
      <div aria-hidden className="pointer-events-none fixed -top-20 -left-20 size-60 rounded-full bg-accent/15 blur-3xl" />
      <div aria-hidden className="pointer-events-none fixed bottom-0 left-0 size-56 -translate-x-1/3 translate-y-1/3 rounded-full bg-primary/40 blur-3xl" />
      <div className="sticky top-0 flex h-screen flex-col">
        <Link href={brand.home} className="relative flex h-16 items-center gap-2 border-b border-white/10 px-5 font-semibold" data-testid="shell-brand">
          <span className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-accent to-primary text-primary-foreground shadow-md">{brand.letter}</span>
          {brand.name}
        </Link>
        <nav className="relative flex-1 overflow-y-auto px-3 py-3" aria-label="Admin">
          <Links items={items} />
        </nav>
      </div>
    </aside>
  );
}

export function AdminMobileNav({ items, brand = ADMIN_BRAND }: { items: NavItem[]; brand?: ShellBrand }) {
  const total = badgeTotal(useAdminBadges());
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="relative lg:hidden" aria-label={total ? `Open admin menu (${total} waiting for action)` : "Open admin menu"}>
          <Menu className="size-5" />
          <CountBadge count={total} label={`${total} waiting for action`} className="absolute -top-1 -right-1 min-w-4 px-1 text-[10px] leading-4" />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="bg-sidebar text-sidebar-foreground" closeLabel="Close menu">
        <SheetHeader>
          <SheetTitle className="text-white">{brand.name}</SheetTitle>
        </SheetHeader>
        <nav className="overflow-y-auto px-3 pb-6" aria-label="Admin mobile">
          <Links items={items} onNavigate />
        </nav>
      </SheetContent>
    </Sheet>
  );
}
