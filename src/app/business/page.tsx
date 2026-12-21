import type { Metadata } from "next";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { Phone, RefreshCw } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { fieldClass } from "@/components/admin/ui";
import { ShopParts, type ShopPart } from "@/components/business/shop-parts";
import { BusinessInstallCard } from "@/components/pwa/business-install";
import { Badge } from "@/components/ui/badge";
import { AppPageTitle } from "@/components/app-ui/details";
import { cn } from "@/lib/utils";
import { requirePermission } from "@/lib/auth/guards";
import { handToCustomer, receiveFromCourier } from "@/lib/business/actions";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatEthiopianPhone } from "@/lib/validation/phone";

export const metadata: Metadata = { title: "Home" };

type Row = {
  order_id: string; order_number: string; stage: string; courier_name: string | null; courier_phone: string | null;
  shop_code: string | null; cancel_note?: string | null; cancelled_at?: string | null; shop_confirmed: boolean; courier_confirmed: boolean; handoff_locked: boolean;
  customer_name: string | null; customer_phone: string | null; pin_locked: boolean; paid_at: string | null; at_shop_at: string | null; collected_at: string | null;
};

const pinInput = (label: string, aria: string) => (
  <label className="flex-1 text-sm">{label}
    <input name="code" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required autoComplete="off" aria-label={aria}
      className={`${fieldClass} mt-1 text-center font-mono text-lg tracking-[0.5em]`} />
  </label>
);

/**
 * Business app Home: only the orders in progress — numbers for them (to accept, to pack, packed, courier coming, ready
 * for pickup, value in progress) and the orders themselves to act on. Finished orders are in Orders (history).
 */
export default async function BusinessHomePage() {
  await requirePermission("partner.own");
  const lang = await getAppLang();
  const t = makeT(lang);
  const supabase = await createSupabaseServerClient();
  const [{ data }, { data: me }, { data: partsData }] = await Promise.all([
    supabase.rpc("partner_orders"), supabase.rpc("partner_me"), supabase.rpc("merchant_parts"),
  ]);
  const rows = (data ?? []) as Row[];
  const parts = (partsData ?? []) as unknown as ShopPart[];
  const sells = !!(me as { sells?: boolean } | null)?.sells;
  const pickup = (me as { is_pickup?: boolean } | null)?.is_pickup !== false;
  const by = (s: string) => rows.filter((r) => r.stage === s);
  const open = parts.filter((x) => x.status === "preparing" || x.status === "ready");
  const showParts = sells || open.length > 0;
  const activeCount = open.length + (pickup ? by("incoming").length + by("at_shop").length + by("expected").length : 0);
  const activeValue = open.reduce((a, x) => a + Number(x.payout_etb ?? 0), 0);
  const etb = (n: number) => `${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${lang === "am" ? "ብር" : "ETB"}`;
  const tiles = [
    ...(showParts ? [
      { id: "to-accept", anchor: "to-prepare", label: t("To accept"), n: open.filter((x) => x.status === "preparing" && !x.accepted_at).length, urgent: true },
      { id: "to-pack", anchor: "to-prepare", label: t("To pack"), n: open.filter((x) => x.status === "preparing" && !!x.accepted_at).length, urgent: false },
      { id: "packed", anchor: "to-prepare", label: t("Packed"), n: open.filter((x) => x.status === "ready").length, urgent: false },
    ] : []),
    ...(pickup ? [
      { id: "courier-coming", anchor: "courier-coming", label: t("Courier coming"), n: by("incoming").length, urgent: false },
      { id: "ready-pickup", anchor: "ready-pickup", label: t("Ready for pickup"), n: by("at_shop").length, urgent: false },
      { id: "expected", anchor: "expected", label: t("Coming soon"), n: by("expected").length, urgent: false },
    ] : []),
  ];
  return (
    <div className="space-y-5">
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- full page load on purpose */}
      <AppPageTitle title={t("Home")} action={<a href="/business" aria-label={t("Refresh")} className="flex size-10 items-center justify-center rounded-full border bg-card hover:bg-secondary"><RefreshCw className="size-4" aria-hidden /></a>} />

      <section aria-label={t("Orders in progress")} className="space-y-3" data-testid="active-stats">
        {showParts && (
          <div className="relative isolate overflow-hidden rounded-2xl border border-white/10 bg-sidebar p-5 text-sidebar-foreground shadow-lg" data-testid="active-value">
            <span className="absolute inset-0 -z-10 bg-lines" aria-hidden />
            <span className="absolute -top-14 -right-10 -z-10 size-40 rounded-full bg-accent/30 blur-3xl" aria-hidden />
            <p className="text-xs opacity-80">{t("Orders in progress")}</p>
            <p className="mt-1 flex items-baseline gap-2"><span className="text-4xl font-semibold tabular-nums">{activeCount}</span>
              <span className="text-sm opacity-80">· <span className="font-semibold text-accent">{etb(activeValue)}</span> {t("your share")}</span></p>
          </div>
        )}
        <nav className="grid grid-cols-3 gap-2" data-testid="order-summary">
          {tiles.map((c) => (
            <a key={c.id} href={`#${c.anchor}`} data-testid={`stat-${c.id}`}
              className={cn("rounded-2xl border p-3 backdrop-blur-sm", c.n ? (c.urgent ? "border-destructive/40 bg-gradient-to-br from-destructive/15 to-card" : "border-primary/40 bg-gradient-to-br from-primary/15 to-card") : "bg-card/90")}>
              <span className={cn("block text-2xl font-semibold tabular-nums", c.n ? (c.urgent ? "text-destructive" : "text-primary") : "text-muted-foreground")}>{c.n}</span>
              <span className="block text-xs leading-tight text-muted-foreground">{c.label}</span>
            </a>
          ))}
        </nav>
      </section>

      {showParts && <div id="to-prepare" className="scroll-mt-16"><ShopParts parts={open} /></div>}

      {pickup && by("cancelled").map((r) => (
        <article key={r.order_id} className="rounded-xl border-2 border-destructive/40 bg-destructive/5 p-4 text-sm" data-testid="cancelled-order">
          <p className="font-semibold text-destructive">{t("Cancelled by Abiye:")} <span className="font-mono">{r.order_number}</span></p>
          {r.customer_name && <p>{t("Customer:")} {r.customer_name}</p>}
          {r.cancel_note && <p>{t("Reason:")} {r.cancel_note}</p>}
          <p className="font-medium">{t("Do not hand it over.")}</p>
        </article>
      ))}

      {pickup && <>
      <section id="courier-coming" className="scroll-mt-16 space-y-3">
        <h2 className="text-sm font-medium">{t("Courier coming")} <span className="text-muted-foreground">({by("incoming").length})</span></h2>
        {by("incoming").length === 0 && <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">{t("No courier is on the way to you.")}</p>}
        {by("incoming").map((r) => (
          <article key={r.order_id} className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm" data-testid="incoming-order">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-lg font-semibold">{r.order_number}</span>
              <Badge variant="info">{t("On the way")}</Badge>
            </div>
            <p className="text-sm">{t("Customer:")} <span className="font-medium">{r.customer_name}</span>
              {r.customer_phone && <> · <a href={`tel:${r.customer_phone}`} className="inline-flex items-center gap-1 text-primary"><Phone className="size-3.5" aria-hidden />{formatEthiopianPhone(r.customer_phone)}</a></>}</p>
            {r.courier_name && (
              <p className="text-sm">{t("Courier:")} <span className="font-medium">{r.courier_name}</span>
                {r.courier_phone && <> · <a href={`tel:${r.courier_phone}`} className="inline-flex items-center gap-1 text-primary"><Phone className="size-3.5" aria-hidden />{formatEthiopianPhone(r.courier_phone)}</a></>}</p>
            )}
            {r.handoff_locked ? <p className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">{t("Too many wrong PINs — hand-over locked. Call the Abiye office.")}</p> : (
              <>
                <div className="rounded-lg border-2 border-primary/40 bg-primary/5 p-3 text-center" data-testid="shop-pin">
                  <p className="text-xs font-medium">{t("Your shop PIN — tell it to the courier")}</p>
                  <p className="font-mono text-3xl font-bold tracking-[0.4em]">{r.shop_code}</p>
                  <p className="text-xs text-muted-foreground">{r.courier_confirmed ? `✓ ${t("The courier has entered it.")}` : t("Waiting for the courier to enter it.")}</p>
                </div>
                {r.shop_confirmed ? <p className="text-sm text-success">✓ {t("You checked the courier's PIN.")}</p> : (
                  <ActionForm action={receiveFromCourier} hidden={{ orderId: r.order_id }} submitLabel="Received" className="flex items-end gap-2 space-y-0 [&_button]:shrink-0">
                    {pinInput(t("Courier's 4-digit PIN"), `${t("Courier PIN for")} ${r.order_number}`)}
                  </ActionForm>
                )}
              </>
            )}
          </article>
        ))}
      </section>

      <section id="ready-pickup" className="scroll-mt-16 space-y-3">
        <h2 className="text-sm font-medium">{t("Ready for pickup")} <span className="text-muted-foreground">({by("at_shop").length})</span></h2>
        {by("at_shop").length === 0 && <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">{t("No orders waiting for customers.")}</p>}
        {by("at_shop").map((r) => (
          <article key={r.order_id} className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm" data-testid="at-shop-order">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-lg font-semibold">{r.order_number}</span>
              <Badge variant="accent">{t("At the shop")}</Badge>
              {r.at_shop_at && <span className="ml-auto text-xs text-muted-foreground">{t("since {date}", { date: formatDateTime(r.at_shop_at, lang) })}</span>}
            </div>
            <p className="text-sm">{t("Customer:")} <span className="font-medium">{r.customer_name}</span>
              {r.customer_phone && <> · <a href={`tel:${r.customer_phone}`} className="inline-flex items-center gap-1 text-primary"><Phone className="size-3.5" aria-hidden />{formatEthiopianPhone(r.customer_phone)}</a></>}</p>
            {r.pin_locked ? <p className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">{t("Too many wrong PINs — order locked. Call the Abiye office.")}</p> : (
              <ActionForm action={handToCustomer} hidden={{ orderId: r.order_id }} submitLabel="Handed over" className="flex items-end gap-2 space-y-0 [&_button]:shrink-0">
                {pinInput(t("Customer's 4-digit PIN"), `${t("Customer PIN for")} ${r.order_number}`)}
              </ActionForm>
            )}
          </article>
        ))}
      </section>

      {by("expected").length > 0 && (
        <section id="expected" className="scroll-mt-16 space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">{t("Coming soon (paid, being prepared)")}</h2>
          <ul className="divide-y rounded-xl border bg-card text-sm">
            {by("expected").map((r) => (
              <li key={r.order_id} className="flex flex-wrap items-center gap-2 px-4 py-2" data-testid="expected-order">
                <span className="font-mono">{r.order_number}</span>
                <span>{r.customer_name}</span>
                {r.customer_phone && <a href={`tel:${r.customer_phone}`} className="text-xs text-primary">{formatEthiopianPhone(r.customer_phone)}</a>}
                <span className="text-xs text-muted-foreground">{r.courier_name ? `${t("courier")} ${r.courier_name}` : t("no courier yet")}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      </>}
      <BusinessInstallCard />
    </div>
  );
}
