import { Phone } from "lucide-react";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { ActionForm } from "@/components/admin/action-form";
import { fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { acceptShopPart, cancelShopPart, handPartToCourier, handPartToCustomer, packShopPart } from "@/lib/business/actions";
import { formatDateTime } from "@/lib/datetime";
import { formatEthiopianPhone } from "@/lib/validation/phone";

export type ShopPart = {
  id: string; order_number: string; status: "preparing" | "ready" | "collected" | "cancelled"; paid_at: string | null;
  subtotal_etb: number; discount_etb?: number; commission_pct: number; commission_etb: number; payout_etb: number; refunded_etb?: number;
  ready_at: string | null; collected_at: string | null; locked: boolean;
  accepted_at?: string | null; accept_due_at?: string | null; house?: boolean;
  /** The customer collects it here (no courier): customer name/phone while open; hand over with their PIN. */
  collect?: boolean; customer_name?: string | null; customer_phone?: string | null; pin_locked?: boolean;
  courier_name: string | null; courier_phone: string | null; cancel_note: string | null;
  items: { name: string; sku: string | null; quantity: number; unit_price_etb?: number; line_total_etb?: number }[] | null;
};


/**
 * Paid orders for this shop: accept (or cancel with a reason) before the deadline, pack the items, then give them to
 * the Abiye courier against the courier's code. Couriers are rung once every shop in the order has accepted.
 */
export async function ShopParts({ parts }: { parts: ShopPart[] }) {
  const lang = await getAppLang();
  const t = makeT(lang);
  const etb = (n: number) => `${Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${lang === "am" ? "ብር" : "ETB"}`;
  const open = parts.filter((p) => p.status === "preparing" || p.status === "ready");
  const done = parts.filter((p) => p.status === "collected" || p.status === "cancelled");
  return (
    <section className="space-y-3" data-testid="shop-parts">
      <h2 className="text-sm font-medium">{t("Sold on Abiye — to prepare")} <span className="text-muted-foreground">({open.length})</span></h2>
      {open.length === 0 && <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">{t("Nothing to prepare right now.")}</p>}
      {open.map((p) => (
        <article key={p.id} className="space-y-3 rounded-xl border bg-card p-4" data-testid="shop-part">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-lg font-semibold">{p.order_number}</span>
            {p.status === "preparing" && !p.accepted_at ? <Badge variant="destructive" data-testid="part-new">{t("New — accept it")}</Badge>
              : p.status === "preparing" ? <Badge variant="warning">{t("To pack")}</Badge>
              : <Badge variant="info">{p.collect ? t("Packed — waiting for the customer") : t("Packed — waiting for the courier")}</Badge>}
            {p.collect && <Badge variant="accent" data-testid="part-collect">{t("Customer collects here")}</Badge>}
            {p.paid_at && <span className="ml-auto text-xs text-muted-foreground">{t("paid {date}", { date: formatDateTime(p.paid_at, lang) })}</span>}
          </div>
          <ul className="divide-y rounded-lg border text-sm">
            {(p.items ?? []).map((i, n) => (
              <li key={n} className="flex items-center gap-2 px-3 py-1.5">
                <span className="font-semibold">{i.quantity}×</span><span className="min-w-0 flex-1">{i.name}</span>
                {i.sku && <span className="font-mono text-xs text-muted-foreground">{i.sku}</span>}
                {i.line_total_etb !== undefined && (
                  <span className="text-right text-xs tabular-nums" data-testid="part-item-price">{t("{amount} each", { amount: etb(Number(i.unit_price_etb)) })}<br /><span className="font-semibold">{etb(Number(i.line_total_etb))}</span></span>
                )}
              </li>
            ))}
          </ul>
          {!p.house && (
            <p className="text-sm">{t("You receive")} <span className="font-semibold" data-testid="part-payout">{etb(p.payout_etb)}</span>
              <span className="text-xs text-muted-foreground"> ({etb(p.subtotal_etb)}{Number(p.discount_etb ?? 0) > 0 && <span data-testid="part-discount"> − {etb(Number(p.discount_etb))} {t("your promotion")}</span>} − {Number(p.commission_pct)}% {t("Abiye fee")})</span></p>
          )}
          {p.collect && (
            <p className="text-sm" data-testid="part-customer">{t("Customer:")} <span className="font-medium">{p.customer_name}</span>
              {p.customer_phone && <> · <a href={`tel:${p.customer_phone}`} className="inline-flex items-center gap-1 text-primary"><Phone className="size-3.5" aria-hidden />{formatEthiopianPhone(p.customer_phone)}</a></>}</p>
          )}
          {p.status === "preparing" && !p.accepted_at ? (
            <div className="space-y-3 rounded-lg border-2 border-destructive/30 bg-destructive/5 p-3" data-testid="part-accept">
              {p.accept_due_at && <p className="text-sm font-medium">{t("Accept before {date}", { date: formatDateTime(p.accept_due_at, lang) })}</p>}
              <ActionForm action={acceptShopPart} hidden={{ partId: p.id }} submitLabel="Accept order" className="[&_button]:w-full" />
              <details className="text-sm">
                <summary className="cursor-pointer text-destructive">{t("Cannot supply it? Cancel the order")}</summary>
                <ActionForm action={cancelShopPart} hidden={{ partId: p.id }} submitLabel="Cancel order" variant="destructive" className="mt-2 space-y-2"
                  confirm="Cancel this order? The customer is told your reason and gets their money back.">
                  <label className="block text-sm">{t("Reason (the customer sees it)")}
                    <textarea name="reason" required minLength={5} maxLength={300} rows={2} className={`${fieldClass} mt-1`} data-testid="part-cancel-reason" />
                  </label>
                </ActionForm>
              </details>
            </div>
          ) : p.collect ? null : p.courier_name ? (
            <p className="text-sm">{t("Courier:")} <span className="font-medium">{p.courier_name}</span>
              {p.courier_phone && <> · <a href={`tel:${p.courier_phone}`} className="inline-flex items-center gap-1 text-primary"><Phone className="size-3.5" aria-hidden />{formatEthiopianPhone(p.courier_phone)}</a></>}</p>
          ) : <p className="text-xs text-muted-foreground">{t("Abiye is finding a courier.")}</p>}
          {p.status === "preparing" && p.accepted_at && (
            <ActionForm action={packShopPart} hidden={{ partId: p.id }} submitLabel={p.house || p.collect ? "Packed" : "Packed — ready for the courier"} />
          )}
          {p.status === "ready" && p.collect && (p.pin_locked
            ? <p className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">{t("Too many wrong PINs — order locked. Call the Abiye office.")}</p>
            : (
              <ActionForm action={handPartToCustomer} hidden={{ partId: p.id }} submitLabel="Handed to customer" className="flex items-end gap-2 space-y-0 [&_button]:shrink-0">
                <label className="flex-1 text-sm">{t("Customer's 4-digit PIN")}
                  <input name="code" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required autoComplete="off" aria-label={`${t("Customer PIN for")} ${p.order_number}`}
                    className={`${fieldClass} mt-1 text-center font-mono text-lg tracking-[0.5em]`} data-testid="part-customer-pin" />
                </label>
              </ActionForm>
            ))}
          {p.status === "ready" && !p.collect && (p.locked
            ? <p className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">{t("Too many wrong codes — hand-over locked. Call the Abiye office.")}</p>
            : (
              <ActionForm action={handPartToCourier} hidden={{ partId: p.id }} submitLabel="Handed to courier" className="flex items-end gap-2 space-y-0 [&_button]:shrink-0">
                <label className="flex-1 text-sm">{t("Courier's 4-digit code")}
                  <input name="code" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required autoComplete="off" aria-label={`${t("Courier code for")} ${p.order_number}`}
                    className={`${fieldClass} mt-1 text-center font-mono text-lg tracking-[0.5em]`} />
                </label>
              </ActionForm>
            ))}
          <p className="text-xs text-muted-foreground">{p.collect
            ? t("The customer collects this order at your shop. No courier. Give it only after their 4-digit PIN is accepted.")
            : t("Give the items only to the Abiye courier, after the code is accepted. Customer details stay with Abiye.")}</p>
        </article>
      ))}
      {done.length > 0 && (
        <ul className="divide-y rounded-xl border bg-card text-sm" data-testid="shop-parts-done">
          {done.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2 px-4 py-2">
              <span className="font-mono">{p.order_number}</span>
              {p.status === "collected"
                ? <span className="text-success">{t("collected")} · {etb(p.payout_etb)}{Number(p.refunded_etb ?? 0) > 0 && <span className="text-destructive"> · −{etb(Number(p.refunded_etb))} {t("refund")}</span>}</span>
                : <span className="text-destructive">{t("cancelled")}{p.cancel_note ? ` — ${p.cancel_note}` : ""}</span>}
              <span className="ml-auto text-xs text-muted-foreground">{p.collected_at ? formatDateTime(p.collected_at, lang) : ""}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
