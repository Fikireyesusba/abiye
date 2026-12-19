"use client";
import { createContext, Suspense, use, useContext, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { refreshAdminBadges } from "@/lib/admin/badge-actions";
import type { AdminBadges } from "@/lib/admin/badges";
import { cn } from "@/lib/utils";

const POLL_MS = 60_000;
const BadgesContext = createContext<AdminBadges>({});

/**
 * Holds the "waiting for action" counts for the admin menu. The server starts
 * counting while the page is sent and streams the result in (the page never
 * waits for it); then they refresh every minute while the tab is visible and
 * whenever the admin comes back to the tab. After an action that refreshes the
 * page, the new counts arrive the same way.
 */
export function AdminBadgesProvider({ feed, children }: { feed: Promise<AdminBadges>; children: React.ReactNode }) {
  const [badges, setBadges] = useState<AdminBadges>({});
  const last = useRef<AdminBadges>({});
  useEffect(() => {
    let stopped = false;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      refreshAdminBadges()
        .then((b) => {
          if (!b || stopped) return;
          // Yellow pop-up for sections that got NEW items since the last check.
          for (const [href, n] of Object.entries(b)) {
            const before = last.current[href as keyof AdminBadges] ?? 0;
            if ((n ?? 0) > before) announce(href, (n ?? 0) - before);
          }
          last.current = b;
          setBadges(b);
        })
        .catch(() => {});
    };
    const timer = window.setInterval(refresh, POLL_MS);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return (
    <BadgesContext.Provider value={badges}>
      {children}
      <Suspense fallback={null}>
        <BadgeFeed feed={feed} onCounts={(b) => { last.current = b; setBadges(b); document.documentElement.dataset.badges = "ready"; }} />
      </Suspense>
    </BadgesContext.Provider>
  );
}

/** Takes the counts the server streams in (first load, and after actions that refresh the page). */
function BadgeFeed({ feed, onCounts }: { feed: Promise<AdminBadges>; onCounts: (b: AdminBadges) => void }) {
  const counts = use(feed);
  const apply = useRef(onCounts);
  useEffect(() => { apply.current = onCounts; });
  useEffect(() => { apply.current(counts); }, [counts]);
  return null;
}

export const useAdminBadges = () => useContext(BadgesContext);

const NEW_LABEL: Record<string, string> = {
  "/admin/payments": "payment(s) to verify", "/admin/identity": "identity check(s) to review", "/admin/wallet": "top-up(s) to verify", "/admin/orders": "paid order(s) to process",
  "/admin/notifications": "failed notification(s)", "/admin/security": "security alert(s)",
  "/admin/inventory": "product(s) low on stock", "/admin/reviews": "review(s) to approve", "/admin/support": "support ticket(s)",
  "/admin/approvals": "account(s) to approve", "/admin/couriers": "paid order(s) without a courier", "/admin/delivery-monitor": "late / locked deliveries",
  "/admin/documents": "document(s) expiring", "/admin/app-users/shop-users": "shop users to link",
  "/admin/internal-tickets": "internal request(s) needing you", "/admin/promotions": "shop promotion(s) to approve",
};
function announce(href: string, added: number) {
  toast(`${added} new ${NEW_LABEL[href] ?? "item(s) waiting"}`, {
    className: "!border-amber-400 !bg-amber-50 !text-black",
    action: { label: "Open", onClick: () => { window.location.href = href; } },
    duration: 10000,
  });
}
export const badgeTotal = (b: AdminBadges) => Object.values(b).reduce((s: number, n) => s + (n ?? 0), 0);

/** Count bubble: yellow = action needed (red only for security alerts). */
export function CountBadge({ count, label, className, tone = "yellow" }: { count: number; label: string; className?: string; tone?: "yellow" | "red" }) {
  if (!count) return null;
  return (
    <span className={cn("inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs leading-5 font-semibold tabular-nums",
      tone === "red" ? "bg-red-600 text-white" : "bg-amber-400 text-black", className)} data-badge-tone={tone}
      aria-label={label} title={label}>
      {count > 99 ? "99+" : count}
    </span>
  );
}

/** Header shortcut: red "N payments to verify". */
export function PendingPaymentsLink() {
  const n = useAdminBadges()["/admin/payments"] ?? 0;
  if (!n) return null;
  return (
    <Link href="/admin/payments?status=pending" className="hidden items-center gap-1.5 rounded-full bg-amber-400 px-3 py-1 text-xs font-semibold text-black hover:bg-amber-300 sm:inline-flex">
      {n} payment{n === 1 ? "" : "s"} to verify
    </Link>
  );
}
