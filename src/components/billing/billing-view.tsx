import { formatDay, formatMonth } from "@/lib/datetime";
import { Badge } from "@/components/ui/badge";
import { formatETB, toSantim } from "@/lib/money";
import { englishT, type T } from "@/lib/i18n/app-text";

export const etb = (n: number | string | null | undefined) => formatETB(toSantim(Number(n ?? 0)));
/** "2026-11-30" → "30 Nov 2026" (a calendar day, no time zone shift). */
export const day = (d: string | null | undefined) => (d ? formatDay(d) : "—");
export const monthName = (m: string) => formatMonth(m);

export type LicencePerson = { id: number; user_id: string; name: string; kind: "free" | "paid"; starts_on: string; ends_on: string | null; is_owner: boolean; note: string | null };
export type LicenceLine = { user_id: string; name: string; kind: "free" | "paid"; from: string; to: string; days: number; amount_etb: number };
export type Statement = {
  month: string; orders: number; sales_etb?: number; commission_etb?: number; shop_share_etb: number;
  licence_billed: boolean; licence_etb: number; licence_lines: LicenceLine[];
};

/** Who uses the shop's licences: the free user and each extra (paid) user, since when, until when. */
/** `t`: the Business app passes its language (English in the admin portal). */
export function LicencePeople({ people, price, t = englishT }: { people: LicencePerson[]; price: number | null; t?: T }) {
  if (!people.length) return <p className="text-sm text-muted-foreground">{t("No users yet.")}</p>;
  return (
    <ul className="divide-y text-sm" data-testid="licence-people">
      {people.map((p) => (
        <li key={p.id} className="flex flex-wrap items-center gap-2 py-2" data-testid="licence" data-kind={p.kind} data-open={p.ends_on ? "false" : "true"}>
          <span className="min-w-0 flex-1">
            <span className="font-medium">{p.name}</span>{p.is_owner && <span className="text-xs text-muted-foreground"> ({t("owner")})</span>}
            <span className="block text-xs text-muted-foreground">{t("User ID")} {p.user_id} · {t("from")} {day(p.starts_on)}{p.ends_on ? ` ${t("to")} ${day(p.ends_on)}` : ""}</span>
          </span>
          {p.kind === "free" ? <Badge variant="success">{t("Free user")}</Badge>
            : <Badge variant={p.ends_on ? "outline" : "warning"}>{t("Extra licence")}{price !== null ? ` · ${etb(price)} / ${t("month")}` : ""}</Badge>}
          {p.ends_on && <Badge variant="outline">{t("ended")}</Badge>}
        </li>
      ))}
    </ul>
  );
}

/** Month by month: sales, Abiye's commission, licences (billed, or the estimate so far). */
/** `shopView` (Business app): only the shop's share — Abiye's commission and the sales total are not shown. */
export function Statements({ months, t = englishT, shopView = false }: { months: Statement[]; t?: T; shopView?: boolean }) {
  return (
    <div className="space-y-2" data-testid="statements">
      {months.map((m, i) => (
        <details key={m.month} className="rounded-lg border p-3 text-sm" open={i === 0} data-testid="statement" data-month={m.month}>
          <summary className="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-medium">{monthName(m.month)}</span>
            {shopView ? <span>{t("Your share")} {etb(m.shop_share_etb)}</span> : <>
              <span>{t("Sales")} {etb(m.sales_etb)}</span>
              <span>{t("Commission")} {etb(m.commission_etb)}</span>
            </>}
            <span data-testid="statement-licence">{t("Licences")} {etb(m.licence_etb)}</span>
            <Badge variant={m.licence_billed ? "success" : "secondary"} className="ml-auto">{t(m.licence_billed ? "Billed" : i === 0 ? "So far" : "Not billed yet")}</Badge>
          </summary>
          <dl className="mt-3 grid gap-1 sm:grid-cols-[14rem_1fr]">
            <dt className="text-muted-foreground">{t("Orders handed over")}</dt><dd>{m.orders}</dd>
            {!shopView && <>
              <dt className="text-muted-foreground">{t("Sales (customers paid)")}</dt><dd>{etb(m.sales_etb)}</dd>
              <dt className="text-muted-foreground">{t("Abiye's commission")}</dt><dd>{etb(m.commission_etb)}</dd>
            </>}
            <dt className="text-muted-foreground">{t(shopView ? "Your share" : "Shop's share of the sales")}</dt><dd data-testid="statement-share">{etb(m.shop_share_etb)}</dd>
            <dt className="text-muted-foreground">{t("User licences")}</dt><dd>{etb(m.licence_etb)} <span className="text-xs text-muted-foreground">({t("taken from the next payment")})</span></dd>
          </dl>
          {m.licence_lines.length > 0 && (
            <table className="mt-3 w-full text-xs">
              <thead><tr className="text-left text-muted-foreground"><th className="py-1">{t("User")}</th><th>{t("Licence")}</th><th>{t("Days")}</th><th className="text-right">{t("Amount")}</th></tr></thead>
              <tbody>
                {m.licence_lines.map((l) => (
                  <tr key={`${l.user_id}-${l.from}`} className="border-t">
                    <td className="py-1">{l.name} <span className="text-muted-foreground">({l.user_id})</span></td>
                    <td>{t(l.kind === "free" ? "Free" : "Extra")}</td>
                    <td>{l.days} ({day(l.from)} – {day(l.to)})</td>
                    <td className="text-right">{etb(l.amount_etb)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </details>
      ))}
    </div>
  );
}
