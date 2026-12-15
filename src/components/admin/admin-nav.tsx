"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Landmark,
  Inbox,
  Receipt,
  BadgeCheck, Store, Smartphone, KeyRound, ToggleRight, Ticket, Power, LifeBuoy, UserCheck, Truck, Building2, Activity, FileText, Star, LineChart, DatabaseBackup, MonitorSmartphone, FileSpreadsheet, Target,
  BarChart3, Bell, Boxes, ShieldAlert, Wallet, Clock, History, Megaphone, CreditCard, FolderTree, LayoutDashboard, Menu, Package, Printer, Settings, ShoppingCart, UserCog, Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { CountBadge, badgeTotal, useAdminBadges } from "./admin-badges";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger, SheetClose } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  "/admin": LayoutDashboard,
  "/admin/orders": ShoppingCart,
  "/admin/payments": CreditCard,
  "/admin/in-store": Store,
  "/admin/wallet": Wallet,
  "/admin/printing": Printer,
  "/admin/products": Package,
  "/admin/categories": FolderTree,
  "/admin/inventory": Boxes,
  "/admin/customers": Users,
  "/admin/staff": UserCog,
  "/admin/app-users": Smartphone,
  "/admin/permissions": KeyRound,
  "/admin/notifications": Bell,
  "/admin/settings": Settings,
  "/admin/services": ToggleRight,
  "/admin/follow-up": Clock,
  "/admin/promotions": Megaphone,
  "/admin/analytics": BarChart3,
  "/admin/activity": History,
  "/admin/security": ShieldAlert,
  "/admin/support": LifeBuoy,
  "/admin/internal-tickets": Ticket,
  "/admin/product-approvals": BadgeCheck,
  "/admin/duty": Power,
  "/admin/users": MonitorSmartphone,
  "/admin/exports": FileSpreadsheet,
  "/admin/performance": Target,
  "/admin/approvals": UserCheck,
  "/admin/couriers": Truck,
  "/admin/partners": Building2,
  "/admin/finance": Landmark,
  "/admin/billing": Receipt,
  "/admin/queues": Inbox,
  "/admin/delivery-monitor": Activity,
  "/admin/documents": FileText,
  "/admin/reviews": Star,
  "/admin/reports": LineChart,
  "/admin/data": DatabaseBackup,
};

export interface NavItem {
  href: string;
  label: string;
  /** Menu heading this entry sits under ("" = no heading). */
  group?: string;
}

const BADGE_LABEL: Record<string, string> = {
  "/admin/payments": "payments waiting for verification",
  "/admin/wallet": "top-ups waiting for verification",
  "/admin/orders": "paid orders waiting to be processed",
  "/admin/printing": "printing jobs waiting for a quote or printing",
  "/admin/notifications": "failed Telegram notifications",
  "/admin/security": "high-risk emails to review",
  "/admin/support": "open support tickets",
  "/admin/inventory": "products low or out of stock",
  "/admin/reviews": "reviews waiting for approval",
  "/admin/approvals": "new accounts waiting for approval",
  "/admin/couriers": "paid orders without a courier",
  "/admin/delivery-monitor": "late or locked deliveries",
  "/admin/documents": "documents / licences / insurance expiring",
  "/admin/app-users": "shop users not linked to a shop",
  "/admin/internal-tickets": "internal requests needing you (new answers, engineering queue, approvals)",
  "/admin/product-approvals": "shop products, changes or photos waiting for approval",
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
  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <div key={g.name || "top"} role="group" aria-label={g.name || undefined} data-nav-group={g.name || undefined}>
          {g.name && <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">{g.name}</p>}
          <ul className="space-y-1">
      {g.items.map((item) => {
        const Icon = ICONS[item.href] ?? LayoutDashboard;
        const active = item.href === "/admin" ? pathname === "/admin" : pathname.startsWith(item.href);
        const n = badges[item.href as keyof typeof badges] ?? 0;
        const why = `${n} ${BADGE_LABEL[item.href] ?? "waiting"} — action needed`;
        const link = (
          <Link
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-3 rounded-md border-l-4 px-3 py-2 text-sm transition-colors",
              n > 0 ? "border-amber-400 bg-amber-400/10" : "border-transparent",
              active ? "bg-sidebar-accent font-medium text-white" : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-white",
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
          </ul>
        </div>
      ))}
    </div>
  );
}

export function AdminSidebar({ items }: { items: NavItem[] }) {
  return (
    <aside className="hidden w-60 shrink-0 bg-sidebar text-sidebar-foreground lg:block print:hidden">
      <div className="sticky top-0 flex h-screen flex-col">
        <Link href="/admin" className="flex h-16 items-center gap-2 px-5 font-semibold">
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">A</span>
          Abiye Admin
        </Link>
        <nav className="flex-1 overflow-y-auto px-3 py-2" aria-label="Admin">
          <Links items={items} />
        </nav>
      </div>
    </aside>
  );
}

export function AdminMobileNav({ items }: { items: NavItem[] }) {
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
          <SheetTitle className="text-white">Abiye Admin</SheetTitle>
        </SheetHeader>
        <nav className="overflow-y-auto px-3 pb-6" aria-label="Admin mobile">
          <Links items={items} onNavigate />
        </nav>
      </SheetContent>
    </Sheet>
  );
}
