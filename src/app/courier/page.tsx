import type { Metadata } from "next";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { MapPin, Navigation, Phone, RefreshCw, Truck } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { CourierInstallCard } from "@/components/pwa/courier-install";
import { requirePermission } from "@/lib/auth/guards";
import { acceptOffer, couldNotDeliver, declineDelivery, declineOffer, deliver, handOffToShop, pickUp, setDuty, takeDelivery } from "@/lib/courier/actions";
import { CourierHomeMap, type HomeNav, type HomeShop } from "@/components/courier/home-map";
import { AutoNavigate } from "@/components/courier/auto-navigate";
import { roadRoute } from "@/lib/geo/route";
import { StartWork } from "@/components/courier/start-work";
import { OfferCountdown } from "@/components/courier/offer-countdown";
import { formatETB, toSantim } from "@/lib/money";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatEthiopianPhone } from "@/lib/validation/phone";

export const metadata: Metadata = { title: "Home" };
const VEHICLE: Record<string, string> = { bicycle: "Bicycle", motorcycle: "Motorcycle", car: "Car", three_wheeler: "Three-wheeler", on_foot: "On foot" };

/**
 * Courier Home: the map with nearby shops, the big Start work button in the middle (Go off duty while working), then
 * offers and the courier's deliveries (only those assigned to them; customer details only while the delivery is open).
 */
export default async function CourierPage({ searchParams }: PageProps<"/courier">) {
  await requirePermission("deliveries.own");
  const lang = await getAppLang();
  const t = makeT(lang);
  const supabase = await createSupabaseServerClient();
  const [{ data }, { data: avail }, { data: stopsData }, { data: offersData }, { data: meData }, { data: loc }, { data: shopsData }, { data: nextData }] = await Promise.all([
    supabase.rpc("courier_deliveries"), supabase.rpc("courier_available"), supabase.rpc("courier_shop_stops"), supabase.rpc("courier_offers_me"),
    supabase.rpc("courier_me"), supabase.rpc("courier_location_me"), supabase.rpc("courier_map_shops"), supabase.rpc("courier_next_stop"),
  ]);
  const me = (meData ?? {}) as { on_duty?: boolean; vehicle?: string | null; plate_number?: string | null };
  const onDuty = !!me.on_duty;
  const hasVehicle = !!me.vehicle && me.vehicle !== "on_foot";
  const where = (loc ?? {}) as { radius_km?: number; lat?: number | null; lng?: number | null };
  const radius = Number(where.radius_km ?? 10);
  // A job to collect (packed shop) or to take to the pick-up shop: Home turns into navigation to that shop.
  const next = nextData?.[0] ?? null;
  const route = next && where.lat != null && where.lng != null ? await roadRoute({ lat: where.lat, lng: where.lng }, { lat: next.lat, lng: next.lng }) : null;
  const nav: HomeNav | null = next ? { name: next.name, lat: next.lat, lng: next.lng, route: route?.points ?? null } : null;
  const directions = next ? `https://www.google.com/maps/dir/?api=1&destination=${next.lat},${next.lng}&travelmode=driving` : "";
  const justAccepted = (await searchParams).go === "1";
  const shops: HomeShop[] = (shopsData ?? []).map((x) => ({ id: x.id, name: x.name, lat: x.lat, lng: x.lng, address: x.address_line, landmark: x.landmark, sells: x.sells, pickup: x.is_pickup }));
  const offers = offersData ?? [];
  const stops = stopsData ?? [];
  const rows = data ?? [];
  const open = rows.filter((r) => r.active);
  const cancelled = rows.filter((r) => r.status === "cancelled");
  const done = rows.filter((r) => !r.active && r.status !== "cancelled");
  const available = avail ?? [];
  return (
    <div className="-mx-4 -mt-4">
      <CourierHomeMap shops={shops} radiusKm={radius} nav={nav} />
      <div className="relative z-10 -mt-6 min-h-[50dvh] space-y-4 rounded-t-3xl bg-background px-4 pt-3 pb-6 shadow-[0_-8px_24px_rgba(0,0,0,0.08)]">
      <div className="mx-auto h-1.5 w-10 rounded-full bg-muted-foreground/25" aria-hidden />
      {next && justAccepted && <AutoNavigate href={directions} />}
      {next && (
        <section className="space-y-3 rounded-2xl border-2 border-primary/40 bg-primary/5 p-4" data-testid="next-stop">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"><MapPin className="size-5" aria-hidden /></span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-muted-foreground uppercase">{t(next.kind === "collect" ? "Collect at" : "Take to")} · <span className="font-mono normal-case">{next.order_number}</span></p>
              <p className="truncate text-lg font-semibold" data-testid="next-stop-name">{next.name}</p>
              {next.address_line && <p className="truncate text-sm text-muted-foreground">{next.address_line}</p>}
            </div>
            {route && <p className="shrink-0 text-right text-sm font-semibold tabular-nums" data-testid="next-stop-eta">{route.minutes} min<span className="block text-xs font-normal text-muted-foreground">{route.km.toLocaleString("en", { maximumFractionDigits: 1 })} km</span></p>}
          </div>
          <a href={directions} target="_blank" rel="noopener" data-testid="navigate"
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary text-base font-semibold text-primary-foreground shadow active:scale-[0.99]">
            <Navigation className="size-5" aria-hidden /> {t("Navigate")}
          </a>
        </section>
      )}
      <section className="flex flex-col items-center gap-2 text-center" data-testid="duty-panel">
        {onDuty ? (
          <>
            <p className="flex items-center gap-2 text-lg font-semibold text-success"><span className="size-2.5 animate-pulse rounded-full bg-success" aria-hidden />{t("You're online")}</p>
            <ActionForm action={setDuty} hidden={{ on: "false" }} submitLabel="Go off duty" variant="outline" className="space-y-0 [&_button]:h-11 [&_button]:rounded-full [&_button]:px-8" />
          </>
        ) : hasVehicle ? (
          <>
            <div className="-mt-1"><StartWork /></div>
            <p className="text-sm text-muted-foreground" data-testid="my-vehicle"><Truck className="mr-1 inline size-4" aria-hidden />{t(VEHICLE[me.vehicle ?? ""] ?? String(me.vehicle))}{me.plate_number ? ` · ${me.plate_number}` : ""}</p>
          </>
        ) : (
          <p className="w-full rounded-xl border-2 border-destructive/40 bg-destructive/5 p-4 text-sm" data-testid="no-vehicle">{t("No vehicle yet. Ask the office.")}</p>
        )}
      </section>
      <div className="flex items-center justify-between border-t pt-4">
        <h1 className="text-lg font-semibold">{t("Jobs")} <span className="text-muted-foreground">({open.length})</span></h1>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- full page load on purpose */}
        <a href="/courier" className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-sm hover:bg-secondary"><RefreshCw className="size-4" aria-hidden /> {t("Refresh")}</a>
      </div>
      {cancelled.map((d) => (
        <div key={d.order_id} className="rounded-xl border-2 border-destructive/40 bg-destructive/5 p-4 text-sm" data-testid="cancelled-delivery">
          <p className="font-semibold text-destructive">{t("Cancelled by the office:")} <span className="font-mono">{d.order_number}</span></p>
          {d.customer_name && <p>{t("Customer:")} {d.customer_name}</p>}
          {d.cancel_note && <p>{t("Reason:")} {d.cancel_note}</p>}
          {d.picked_up_at && <p className="font-medium">{t("Do not deliver — bring the parcel back to the office.")}</p>}
        </div>
      ))}
      {offers.map((o) => (
        <section key={o.offer_id} className="space-y-3 rounded-xl border-2 border-primary bg-primary/5 p-4" data-testid="delivery-offer">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">{t("New delivery for you")}</h2>
            <span className="font-mono">{o.order_number}</span>
            <span className="ml-auto text-sm">{t("Answer within")} <OfferCountdown seconds={Number(o.seconds_left)} /></span>
          </div>
          <p className="text-sm">{o.city}{o.partner_shop ? ` · ${t("to partner shop {shop}", { shop: o.partner_shop })}` : ""}
            {Number(o.shops) > 0 && ` · ${t("collect from {n} shop(s)", { n: String(o.shops) })}`}</p>
          {o.distance_km !== null && o.distance_km !== undefined && (
            <p className="text-sm" data-testid="offer-distance">{t("{km} km from you to the shop", { km: Number(o.distance_km).toLocaleString("en", { maximumFractionDigits: 1 }) })}</p>
          )}
          <p className="text-sm font-medium">{t("you earn {amount}", { amount: formatETB(toSantim(Number(o.pay_etb)), lang) })}</p>
          <div className="grid grid-cols-2 gap-2">
            <ActionForm action={acceptOffer} hidden={{ offerId: o.offer_id }} submitLabel="Accept" className="space-y-1 [&_button]:w-full" />
            <ActionForm action={declineOffer} hidden={{ offerId: o.offer_id }} submitLabel="Decline" variant="outline" className="space-y-1 [&_button]:w-full" />
          </div>
        </section>
      ))}
      {available.length > 0 && (
        <section className="space-y-2" data-testid="open-deliveries">
          <h2 className="text-sm font-medium">{t("Available jobs")} ({available.length})</h2>
          <ul className="divide-y rounded-xl border bg-card text-sm">
            {available.map((a) => (
              <li key={a.order_id} className="flex flex-wrap items-center gap-2 px-4 py-2">
                <span className="font-mono font-semibold">{a.order_number}</span>
                <span className="text-muted-foreground">{a.partner_shop ? `${t("to partner shop {shop}", { shop: a.partner_shop })} · ` : ""}{a.city}</span>
                <span className="text-xs text-muted-foreground">{t("you earn {amount}", { amount: formatETB(toSantim(Number(a.pay_etb)), lang) })}</span>
                <ActionForm action={takeDelivery} hidden={{ orderId: a.order_id }} submitLabel="Take it" size="sm" className="ml-auto space-y-0" />
              </li>
            ))}
          </ul>
        </section>
      )}
      {open.length === 0 && <p className="rounded-xl border bg-card p-6 text-center text-muted-foreground">{t("No deliveries assigned to you right now.")}</p>}
      <ul className="space-y-4">
        {open.map((d) => {
          const onTheWay = d.status === "out_for_delivery";
          const shop = d.partner_shop;
          const map = (shop && d.partner_map_url) || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([d.address_line, d.city, "Ethiopia"].filter(Boolean).join(", "))}`;
          return (
            <li key={d.order_id} className="space-y-3 rounded-xl border bg-card p-4" data-testid="delivery">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-lg font-semibold">{d.order_number}</span>
                <Badge variant={onTheWay ? "info" : d.ready ? "warning" : "secondary"}>{t(onTheWay ? "On the way" : d.ready ? "Ready — pick up" : "Being prepared")}</Badge>
                {shop && <Badge variant="outline">{t("Partner shop")}</Badge>}
              </div>
              {d.fail_reason && !onTheWay && <p className="rounded-md bg-warning/10 p-2 text-sm">{t("Last try failed:")} {d.fail_reason}</p>}
              <div className="space-y-1 text-sm">
                <p className="font-medium" data-testid="delivery-customer">{t("Customer:")} {d.customer_name}</p>
                {shop && <p className="font-medium">{t("Take it to:")} {shop}</p>}
                {shop && d.partner_phone && (
                  <a href={`tel:${d.partner_phone}`} className="inline-flex items-center gap-1 text-primary"><Phone className="size-4" aria-hidden /> {d.partner_phone}</a>
                )}
                {d.customer_phone && (
                  <a href={`tel:${d.customer_phone}`} className="inline-flex items-center gap-1 text-primary"><Phone className="size-4" aria-hidden /> {formatEthiopianPhone(d.customer_phone)}</a>
                )}
                <a href={map} target="_blank" rel="noopener noreferrer" className="flex items-start gap-1 text-primary">
                  <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden /> <span>{[d.city, d.address_line].filter(Boolean).join(" — ")}</span>
                </a>
                {d.partner_landmark && <p className="text-muted-foreground">{t("Landmark:")} {d.partner_landmark}</p>}
                {d.partner_hours && <p className="text-muted-foreground">{t("Open:")} {d.partner_hours}</p>}
                {d.delivery_instructions && <p className="text-muted-foreground">{t("Note:")} {d.delivery_instructions}</p>}
              </div>
              {!onTheWay && stops.some((s) => s.order_id === d.order_id) && (
                <div className="space-y-2" data-testid="shop-stops">
                  <p className="text-sm font-medium">{t("Collect from")}</p>
                  {stops.filter((s) => s.order_id === d.order_id).map((s) => (
                    <div key={s.part_id} className="space-y-1 rounded-lg border p-3 text-sm" data-testid="shop-stop">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{s.shop}</span>
                        <span className="text-xs text-muted-foreground">{t(s.items === 1 ? "{n} item" : "{n} items", { n: s.items })}</span>
                        <Badge className="ml-auto" variant={s.status === "collected" ? "success" : s.status === "ready" ? "warning" : "secondary"}>
                          {t(s.status === "collected" ? "Collected" : s.status === "ready" ? "Packed — collect" : "Being packed")}</Badge>
                      </div>
                      <a href={s.map_url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([s.address_line, s.city, "Ethiopia"].filter(Boolean).join(", "))}`}
                        target="_blank" rel="noopener noreferrer" className="flex items-start gap-1 text-primary">
                        <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden /> <span>{[s.city, s.address_line].filter(Boolean).join(" — ")}</span>
                      </a>
                      {s.phone && <a href={`tel:${s.phone}`} className="inline-flex items-center gap-1 text-primary"><Phone className="size-4" aria-hidden /> {s.phone}</a>}
                      {s.landmark && <p className="text-muted-foreground">{t("Landmark:")} {s.landmark}</p>}
                      {s.status === "ready" && (s.locked
                        ? <p className="rounded-md bg-destructive/10 p-2 text-destructive">{t("Too many wrong codes — call the Abiye office.")}</p>
                        : (
                          <div className="rounded-lg border-2 border-primary/40 bg-primary/5 p-2 text-center" data-testid="stop-code">
                            <p className="text-xs font-medium">{t("Tell this code to the shop")}</p>
                            <p className="font-mono text-2xl font-bold tracking-[0.4em]">{s.code}</p>
                          </div>
                        ))}
                    </div>
                  ))}
                </div>
              )}
              {!onTheWay ? (
                <div className="space-y-2">
                  {d.ready ? (
                    <ActionForm action={pickUp} hidden={{ orderId: d.order_id }} submitLabel="Picked up — on my way" className="[&_button]:w-full" />
                  ) : (
                    <p className="rounded-md bg-muted p-3 text-center text-sm" data-testid="being-prepared">{t(stops.some((s) => s.order_id === d.order_id) ? "Being packed" : "Being prepared")}</p>
                  )}
                  <details className="text-sm">
                    <summary className="cursor-pointer text-muted-foreground">{t("Can't take this delivery?")}</summary>
                    <ActionForm action={declineDelivery} hidden={{ orderId: d.order_id }} submitLabel="Decline" variant="outline" size="sm" className="mt-2 space-y-2"
                      confirm="Decline this delivery? It goes back to the office and you are set off duty.">
                      <input name="reason" required minLength={3} maxLength={300} placeholder={t("Why (e.g. motorbike broke down)")} aria-label={`${t("Reason for declining")} ${d.order_number}`} className={fieldClass} />
                    </ActionForm>
                  </details>
                </div>
              ) : (
                <div className="space-y-3 border-t pt-3">
                  {shop ? (
                    <div className="space-y-3" data-testid="handoff">
                      <div className="rounded-lg border-2 border-primary/40 bg-primary/5 p-3 text-center">
                        <p className="text-xs font-medium">{t("Your hand-over PIN — tell it to the shop")}</p>
                        <p className="font-mono text-3xl font-bold tracking-[0.4em]" data-testid="courier-handoff-pin">{d.handoff_code}</p>
                        <p className="text-xs text-muted-foreground">{d.handoff_shop_done ? `✓ ${t("The shop has entered it.")}` : t("Waiting for the shop to enter it.")}</p>
                      </div>
                      {d.handoff_courier_done ? <p className="text-sm text-success">✓ {t("You checked the shop's PIN.")}</p> : (
                        <ActionForm action={handOffToShop} hidden={{ orderId: d.order_id }} submitLabel="Handed to shop" className="flex items-end gap-2 space-y-0 [&_button]:shrink-0">
                          <label className="flex-1 text-sm">{t("Shop's 4-digit PIN")}
                            <input name="code" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required autoComplete="off" className={`${fieldClass} mt-1 text-center font-mono text-lg tracking-[0.5em]`} aria-label={`${t("Shop PIN for")} ${d.order_number}`} />
                          </label>
                        </ActionForm>
                      )}
                    </div>
                  ) : (
                  <ActionForm action={deliver} hidden={{ orderId: d.order_id }} submitLabel="Delivered" className="flex items-end gap-2 space-y-0 [&_button]:shrink-0">
                    <label className="flex-1 text-sm">{t("Customer's 4-digit PIN")}
                      <input name="code" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required autoComplete="off" className={`${fieldClass} mt-1 text-center font-mono text-lg tracking-[0.5em]`} aria-label={`${t("Delivery code for")} ${d.order_number}`} />
                    </label>
                  </ActionForm>
                  )}
                  <details className="text-sm">
                    <summary className="cursor-pointer text-muted-foreground">{t("Couldn't deliver?")}</summary>
                    <ActionForm action={couldNotDeliver} hidden={{ orderId: d.order_id }} submitLabel="Couldn't deliver" variant="outline" size="sm" className="mt-2 space-y-2">
                      <input name="reason" required minLength={3} maxLength={300} placeholder={t("What happened (e.g. customer not answering)")} aria-label={`${t("Reason for")} ${d.order_number}`} className={fieldClass} />
                    </ActionForm>
                  </details>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {done.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">{t("Done today")}</h2>
          <ul className="divide-y rounded-xl border bg-card text-sm">
            {done.map((d) => (
              <li key={d.order_id} className="flex items-center gap-2 px-4 py-2">
                <span className="font-mono">{d.order_number}</span>
                <span className="ml-auto text-xs text-muted-foreground">{d.delivered_at ? formatDateTime(d.delivered_at, lang) : ""}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <CourierInstallCard />
      </div>
    </div>
  );
}
