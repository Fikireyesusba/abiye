"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Package, ShoppingBag, Store, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/components/app-lang/app-lang";

/** Bottom tabs of the Abiye Business app (phone-first). A red dot on "Shop settings" = an unread answer on a ticket. */
export function BusinessNav({ waiting, sells = false, productsPending = 0, tickets = 0 }: { waiting: number; sells?: boolean; productsPending?: number; tickets?: number }) {
  const path = usePathname();
  const t = useT();
  const tabs = [
    { href: "/business", label: "Orders", icon: Package, badge: waiting },
    ...(sells ? [{ href: "/business/products", label: "My products", icon: ShoppingBag, badge: productsPending }] : []),
    { href: "/business/earnings", label: "Sales & pay", icon: Wallet },
    { href: "/business/shop", label: "Shop settings", icon: Store, dot: tickets > 0 },
  ];
  return (
    <nav aria-label="Business" className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <ul className={cn("mx-auto grid max-w-xl", tabs.length === 4 ? "grid-cols-4" : "grid-cols-3")}>
        {tabs.map((tab) => {
          const { href, label, icon: Icon, badge } = tab;
          const dot = "dot" in tab && tab.dot;
          const active = href === "/business" ? path === "/business" : path.startsWith(href);
          return (
            <li key={href}>
              <Link href={href} aria-current={active ? "page" : undefined}
                className={cn("relative flex flex-col items-center gap-0.5 py-2 text-xs", active ? "text-primary" : "text-muted-foreground")}>
                <Icon className="size-5" aria-hidden />
                {t(label)}
                {!!badge && <span className="absolute top-1 right-1/4 min-w-4 rounded-full bg-destructive px-1 text-[10px] leading-4 text-white" aria-label={t("{n} waiting", { n: badge })} data-testid={`tab-badge-${label}`}>{badge}</span>}
                {dot && <span className="absolute top-1.5 right-[calc(25%+0.25rem)] size-2.5 rounded-full bg-destructive" data-testid="nav-ticket-dot" aria-label={t("New answer on your ticket")} />}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
