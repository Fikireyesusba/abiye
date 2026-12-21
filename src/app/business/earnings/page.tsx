import type { Metadata } from "next";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { AppPageTitle, StatGrid } from "@/components/app-ui/details";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";

const formatDay = (d: string | undefined, lang: "en" | "am", fallback: string) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString(lang === "am" ? "am-ET" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : fallback);
import { formatETB, toSantim } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Sales" };

/** What the shop earned (handling fee per collected order), what is still to be paid, and past payments. */
export default async function BusinessEarningsPage() {
  await requirePermission("partner.own");
  const lang = await getAppLang();
  const t = makeT(lang);
  const etb = (n: number | string | null | undefined) => formatETB(toSantim(Number(n ?? 0)), lang);
  const supabase = await createSupabaseServerClient();
  // RLS: only this shop's rows.
  const { data: sched } = await supabase.rpc("payout_schedule");
  const schedule = formatDay((sched as { current_period_end?: string } | null)?.current_period_end, lang, t("the next pay day"));
  const [{ data: me }, { data: earnings }] = await Promise.all([
    supabase.rpc("partner_me"),
    supabase.from("partner_earnings").select("id, order_number, amount_etb, earned_at, payout_id, kind, reason").order("earned_at", { ascending: false }).limit(100),
  ]);
  const m = (me ?? {}) as Record<string, number | string>;
  const sells = (me as { sells?: boolean } | null)?.sells === true;
  const cards = [
    { label: t("This month"), value: etb(m.month_etb), hint: t("{n} orders", { n: m.month_orders ?? 0 }) },
    { label: t("To be paid"), value: etb(m.unpaid_etb), strong: true },
    sells ? { label: t("Sales this month"), value: etb(m.month_sales_etb) } : { label: t("Fee per order"), value: etb(m.handling_fee_etb) },
    { label: t("Orders (all time)"), value: String(m.total_orders ?? 0) },
  ];
  return (
    <div className="space-y-5">
      <AppPageTitle title={t("Sales")} />
      <StatGrid items={cards} testId="business-earning-cards" />
      <p className="text-xs text-muted-foreground" data-testid="payout-schedule">{t("Next payment: earnings up to")} <strong>{schedule}</strong></p>
      <section className="space-y-2">
        <h2 className="text-sm font-medium">{t("Sales")}</h2>
        {(earnings ?? []).length === 0 ? <p className="text-sm text-muted-foreground">{t("No orders yet.")}</p> : (
          <ul className="divide-y rounded-xl border bg-card text-sm" data-testid="business-earnings-list">
            {(earnings ?? []).map((e) => (
              <li key={e.id} className="flex items-center gap-2 px-4 py-2">
                {e.kind === "adjustment"
                  ? <span className="text-xs"><span className="font-medium">{t(Number(e.amount_etb) > 0 ? "Bonus" : "Deduction")}</span> · {e.reason}</span>
                  : <span className="font-mono">{e.order_number}{e.kind === "sale" && <span className="ml-1 font-sans text-xs text-primary">{t("sale")}</span>}</span>}
                <span className="text-xs text-muted-foreground">{formatDateTime(e.earned_at, lang)}</span>
                <span className="ml-auto tabular-nums">{etb(e.amount_etb)}</span>
                <span className={`w-12 text-right text-xs ${e.payout_id ? "text-success" : "text-muted-foreground"}`}>{t(e.payout_id ? "paid" : "unpaid")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
