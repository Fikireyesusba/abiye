import type { Metadata } from "next";
import Link from "next/link";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { AppPageTitle, StatGrid } from "@/components/app-ui/details";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Orders" };

type Past = { kind: "sold" | "pickup"; order_number: string; status: "collected" | "cancelled"; payout_etb?: number; refunded_etb?: number;
  items?: number; cancel_note?: string | null; at: string };
const PERIODS = [7, 30, 90, 365] as const;

/** Business app → Orders: the order history (finished orders) for a period. Orders in progress are on Home. */
export default async function BusinessOrderHistoryPage({ searchParams }: PageProps<"/business/orders">) {
  await requirePermission("partner.own");
  const lang = await getAppLang();
  const t = makeT(lang);
  const asked = Number((await searchParams).days);
  const days = (PERIODS as readonly number[]).includes(asked) ? asked : 30;
  const { data } = await (await createSupabaseServerClient()).rpc("business_order_history", { p_days: days });
  const list = (Array.isArray(data) ? data : []) as unknown as Past[];
  const etb = (n: number) => `${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${lang === "am" ? "ብር" : "ETB"}`;
  const collected = list.filter((x) => x.status === "collected");
  const sold = collected.filter((x) => x.kind === "sold");
  const earned = sold.reduce((a, x) => a + Number(x.payout_etb ?? 0) - Number(x.refunded_etb ?? 0), 0);
  const label = (d: number) => (d === 365 ? t("1 year") : t("{n} days", { n: d }));
  return (
    <div className="space-y-5">
      <AppPageTitle title={t("Orders")} />
      <nav className="flex gap-2 overflow-x-auto" aria-label={t("Period")} data-testid="history-period">
        {PERIODS.map((d) => (
          <Link key={d} href={`/business/orders?days=${d}`} aria-current={d === days ? "page" : undefined}
            className={cn("shrink-0 rounded-full border px-4 py-1.5 text-sm", d === days ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>{label(d)}</Link>
        ))}
      </nav>
      <StatGrid testId="history-stats" items={[
        { label: t("Orders"), value: String(list.length) },
        { label: t("Collected"), value: String(collected.length) },
        { label: t("Cancelled"), value: String(list.length - collected.length) },
        ...(sold.length || list.some((x) => x.kind === "sold") ? [{ label: t("Your share"), value: etb(earned), strong: true }] : []),
      ]} />
      {list.length === 0
        ? <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground" data-testid="history-empty">{t("No orders in this period.")}</p>
        : (
          <ul className="divide-y rounded-2xl border bg-card text-sm" data-testid="order-history">
            {list.map((x) => (
              <li key={`${x.kind}-${x.order_number}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3" data-testid="history-row">
                <span className="font-mono font-medium">{x.order_number}</span>
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{x.kind === "sold" ? t("Sold") : t("Pick-up")}</span>
                {x.status === "collected"
                  ? <span className="text-success">{t("collected")}{x.kind === "sold" && <> · {etb(Number(x.payout_etb ?? 0))}</>}
                      {Number(x.refunded_etb ?? 0) > 0 && <span className="text-destructive"> · −{etb(Number(x.refunded_etb))} {t("refund")}</span>}</span>
                  : <span className="text-destructive">{t("cancelled")}{x.cancel_note ? ` — ${x.cancel_note}` : ""}</span>}
                <span className="ml-auto text-xs text-muted-foreground">{formatDateTime(x.at, lang)}</span>
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}
