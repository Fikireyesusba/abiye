import type { Metadata } from "next";
import Link from "next/link";
import { AppPageTitle } from "@/components/app-ui/details";
import { getLocale, getTranslations } from "next-intl/server";
import { PackageSearch } from "lucide-react";
import { StatusBadge } from "@/components/status/status-badge";
import { requireCustomer } from "@/lib/account/session";
import { formatDateTime } from "@/lib/datetime";
import { formatETB, toSantim } from "@/lib/money";
import { rateLimit } from "@/lib/security/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Locale } from "@/i18n/config";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("account");
  return { title: t("myOrders"), robots: { index: false } };
}

/** My orders: one line per order (tap to open it). Unpaid orders that expired or were cancelled are not listed. */
export default async function MyOrdersPage() {
  const user = await requireCustomer("/account/orders");
  const [t, locale] = await Promise.all([getTranslations(), getLocale() as Promise<Locale>]);
  // Unpaid orders past their payment time are closed first (releases their stock). Rate limited per customer.
  if (await rateLimit(`orders:expire:${user.id}`, 30, 3600)) await getSupabaseAdmin().rpc("expire_unpaid_orders").then(() => null, () => null);
  // RLS: a customer can only read their own orders.
  const supabase = await createSupabaseServerClient();
  const { data: orders } = await supabase.from("orders").select("id, order_number, status, payment_status, total_etb, created_at, delivery_code, fulfillment_method, partner_shop_id").eq("user_id", user.id)
    .order("created_at", { ascending: false }).limit(100);
  // An order exists only once its payment is accepted. Checkouts still being paid (30 minutes) or checked
  // by our team are shown apart, so the customer can finish paying.
  const PAID = ["verified", "refunded"];
  const list = (orders ?? []).filter((o) => PAID.includes(o.payment_status));
  const waiting = (orders ?? []).filter((o) => ["awaiting_payment", "pending_verification"].includes(o.status));
  // Each order: number, date, total, status and a Track button (status timeline on the order page).
  const Row = ({ href, number, at, total, badge, pin }: { href: string; number: string; at: string; total: number | null; badge: React.ReactNode; pin?: string | null }) => (
    <li className="flex items-center gap-3 px-4 py-3" data-testid="order-row">
      <span className="min-w-0 flex-1 space-y-1">
        <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <span className="font-medium break-all">{number}</span>
          {total !== null && <span className="text-sm font-medium tabular-nums whitespace-nowrap">{formatETB(toSantim(total), locale)}</span>}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-xs whitespace-nowrap text-muted-foreground">{formatDateTime(at, locale)}</span>
          {badge}
        </span>
        {pin && <span className="inline-block rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium" data-testid="order-pin">{t("order.deliveryCodeTitle")}: <span className="font-mono text-sm font-bold tracking-widest">{pin}</span></span>}
      </span>
      <Link href={href} className="inline-flex shrink-0 items-center gap-1 rounded-lg border bg-card px-3 py-1.5 text-sm font-medium hover:bg-secondary" data-testid="track-button">
        <PackageSearch className="size-4" aria-hidden /> {t("account.track")}
      </Link>
    </li>
  );

  return (
    <div className="mx-auto w-full max-w-xl space-y-5 px-4 py-6 sm:py-10">
      <AppPageTitle title={t("account.myOrders")} count={list.length} />
      {waiting.length > 0 && (
        <section className="rounded-2xl border border-warning/40 bg-warning/5 p-4" data-testid="waiting-payment">
          <h2 className="mb-1 text-sm font-semibold">{t("account.waitingTitle")}</h2>
          <p className="mb-2 text-xs text-muted-foreground">{t("account.waitingText")}</p>
          <ul className="-mx-4 divide-y text-sm">
            {waiting.map((o) => <Row key={o.id} href={`/order-success/${o.id}`} number={t("account.checkoutLabel")} at={o.created_at} total={o.total_etb} badge={<StatusBadge kind="order" status={o.status} />} />)}
          </ul>
        </section>
      )}
      <section>
        {!list.length ? (
          <p className="text-sm text-muted-foreground">{t("account.noOrders")} <Link href="/shop" className="text-primary underline">{t("nav.shop")}</Link></p>
        ) : (
          <ul className="divide-y overflow-hidden rounded-2xl border bg-card" data-testid="my-orders">
            {list.map((o) => <Row key={o.id} href={`/order-success/${o.id}`} number={o.order_number} at={o.created_at} total={o.total_etb} badge={<StatusBadge kind="order" status={o.status} />}
              pin={(o.fulfillment_method === "delivery" || o.partner_shop_id) && ["confirmed", "processing", "out_for_delivery", "ready_for_pickup"].includes(o.status) ? o.delivery_code : null} />)}
          </ul>
        )}
      </section>
    </div>
  );
}
