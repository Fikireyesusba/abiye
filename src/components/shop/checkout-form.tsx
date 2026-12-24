"use client";
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { AlertTriangle, Loader2, LocateFixed, Lock, MapPin, Search, Tag, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { cart, pendingCheckout, readFulfillmentPrefs, saveFulfillmentPrefs, type FulfillmentPrefs } from "@/lib/cart/store";
import { useCartDetails } from "@/lib/cart/use-cart-details";
import type { ServiceNotices } from "./cart-view";
import type { AppErrorCode } from "@/lib/errors";
import { formatETB, santim, toSantim } from "@/lib/money";
import { placeOrder, previewPromotion, type PromoPreview } from "@/lib/orders/checkout-action";
import { searchPickupPlaces } from "@/lib/geo/pickup-search-action";
import { computeCartTotals, pickupStops } from "@/lib/pricing/cart";
import { localized, type Locale } from "@/i18n/config";
import { cn } from "@/lib/utils";

const IDEM_KEY = "checkout:idempotency:v1";

/** One key per checkout attempt; reused on retries so a double-submit never creates two orders. */
function idempotencyKey(): string {
  try {
    const existing = sessionStorage.getItem(IDEM_KEY);
    if (existing) return existing;
    const k = crypto.randomUUID();
    sessionStorage.setItem(IDEM_KEY, k);
    return k;
  } catch {
    return crypto.randomUUID();
  }
}

/** Straight-line km between two points (only in the browser: the customer's location is never sent anywhere). */
function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = Math.PI / 180;
  const x = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(x));
}

type FieldErrors = Partial<Record<"fullName" | "phone" | "deliveryZoneId" | "addressLine" | "instructions", AppErrorCode>>;

export function CheckoutForm({
  shopAddress,
  email,
  defaults,
  walletBalance = 0,
  walletEnabled = false,
  notices = {},
}: {
  shopAddress: string;
  email: string;
  defaults: { fullName: string; phone: string; address?: string; zoneId?: string | null };
  walletBalance?: number;
  /** Show "pay with my balance" (also when the balance is too low, with a Top up link). */
  walletEnabled?: boolean;
  /** Notice while the shop is switched off. */
  notices?: ServiceNotices;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const router = useRouter();
  const { items, productItems, details, error: loadError, refresh, removed } = useCartDetails();
  // The account's saved delivery city/address prefill checkout (a choice made on this device wins).
  const [prefs, setPrefs] = useState<FulfillmentPrefs>(() => {
    const p = readFulfillmentPrefs();
    return p.deliveryZoneId || !defaults.zoneId ? p : { ...p, deliveryZoneId: defaults.zoneId };
  });
  const [form, setForm] = useState({ fullName: defaults.fullName, phone: defaults.phone, addressLine: defaults.address ?? "", instructions: "" });
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<AppErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  const [promoInput, setPromoInput] = useState("");
  const [applied, setPromo] = useState<(Extract<PromoPreview, { ok: true }> & { basket: string }) | null>(null);
  const [promoError, setPromoError] = useState<{ code: AppErrorCode; detail?: string } | null>(null);
  const [promoPending, startPromo] = useTransition();
  const [payMethod, setPayMethod] = useState<"bank_transfer" | "wallet">("bank_transfer");
  // "Use my current location": pick-up shops nearest to the customer first (the position stays in this browser).
  const [myPos, setMyPos] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<"denied" | "unavailable" | null>(null);
  // Or the area the customer types (address search): the chosen place sorts the pick-up points the same way.
  const [placeQuery, setPlaceQuery] = useState("");
  const [places, setPlaces] = useState<{ label: string; lat: number; lng: number }[] | null>(null);
  const [placeError, setPlaceError] = useState<"short" | "busy" | "unavailable" | "none" | null>(null);
  const [placeLabel, setPlaceLabel] = useState<string | null>(null);
  const [searching, startSearch] = useTransition();

  const view = useMemo(() => {
    if (!details) return null;
    const byId = new Map(details.products.map((p) => [p.id, p]));
    const lines = productItems.map((item) => ({ item, product: byId.get(item.productId) ?? null }));
    const problem = lines.some(({ item, product }) => !product || (product.available !== null && product.available < item.quantity));
    const partnerOk = details.partnerShops.length > 0;
    // Marketplace: shop items travel with a courier (no collection at our office); each extra place costs more delivery.
    const okLines = lines.filter((l) => l.product);
    const stops = pickupStops(okLines.map((l) => l.product!.shopId));
    const shopItems = okLines.some((l) => l.product!.shopId);
    const pickupOk = details.pickupEnabled && !shopItems;
    // Every item from one marketplace shop in the customer's city (Personal details, else the delivery city
    // picked here): they can collect it there themselves — free, no courier.
    const myCity = defaults.zoneId ?? prefs.deliveryZoneId;
    const collect = details.collectShop && (!myCity || myCity === details.collectShop.zone_id) ? details.collectShop : null;
    const method: "delivery" | "pickup" | "partner" | "collect" =
      prefs.method === "collect" && collect ? "collect"
        : prefs.method === "partner" && partnerOk ? "partner"
        : prefs.method === "pickup" && pickupOk ? "pickup" : details.deliveryEnabled ? "delivery" : pickupOk || !partnerOk ? "pickup" : "partner";
    const shop = method === "partner" ? (details.partnerShops.find((s) => s.id === prefs.partnerShopId) ?? null) : null;
    // A partner shop costs the delivery price of its city (same bigger-purchase discount).
    const zone = method === "collect" ? null : method === "partner" ? (shop ? { id: shop.zone_id, fee_etb: shop.fee_etb } : null) : (details.zones.find((z) => z.id === prefs.deliveryZoneId) ?? null);
    const totals = computeCartTotals(
      [
        ...lines.filter((l) => l.product).map((l) => ({ unitPrice: toSantim(l.product!.unit_price_etb), quantity: l.item.quantity })),
      ],
      {
        fulfillment: method === "partner" ? "delivery" : method === "collect" ? "pickup" : method,
        zoneFee: zone ? toSantim(zone.fee_etb) : null,
        freeDeliveryThreshold: details.freeDeliveryThresholdEtb !== null ? toSantim(details.freeDeliveryThresholdEtb) : null,
        deliveryDiscounts: details.deliveryDiscounts,
        stops, extraStopPct: details.extraStopPct,
      },
    );
    return { lines, problem, method, zone, shop, totals, stops, shopItems, pickupOk, collect };
  }, [details, productItems, prefs, defaults.zoneId]);

  // The previewed discount depends on the basket: it is dropped after any change.
  const basketKey = JSON.stringify(items);
  const promo = applied && applied.basket === basketKey ? applied : null;

  const cartLines = () =>
    items.map((i) => ({ type: "product" as const, productId: i.productId, quantity: i.quantity }));
  const applyPromo = () => {
    const code = promoInput.trim();
    if (!code) return;
    setPromoError(null);
    startPromo(async () => {
      const res = await previewPromotion(
        code,
        cartLines(),
      ).catch(() => ({ ok: false as const, error: "unexpected" as AppErrorCode }));
      if (res.ok) {
        setPromo({ ...res, basket: basketKey });
        setPromoInput("");
      } else {
        setPromo(null);
        setPromoError({ code: res.error, detail: "detail" in res ? res.detail : undefined });
      }
    });
  };

  const updatePrefs = (p: FulfillmentPrefs) => {
    setPrefs(p);
    saveFulfillmentPrefs(p);
  };
  const pickupShops = useMemo(() => {
    const list = (details?.partnerShops ?? []).map((s) => ({ ...s, away: myPos && s.lat != null && s.lng != null ? kmBetween(myPos, { lat: s.lat, lng: s.lng }) : null }));
    return myPos ? [...list].sort((a, b) => (a.away ?? Infinity) - (b.away ?? Infinity)) : list;
  }, [details, myPos]);
  // Sort every pick-up point from this position (nearest first) and choose the nearest (the customer can pick another).
  const sortFrom = (pos: { lat: number; lng: number }, label: string | null) => {
    setMyPos(pos);
    setPlaceLabel(label);
    const nearest = (details?.partnerShops ?? []).filter((s) => s.lat != null && s.lng != null)
      .sort((a, b) => kmBetween(pos, { lat: a.lat!, lng: a.lng! }) - kmBetween(pos, { lat: b.lat!, lng: b.lng! }))[0];
    if (nearest) updatePrefs({ ...prefs, method: "partner", partnerShopId: nearest.id });
  };
  const findPlace = () => {
    setPlaceError(null);
    setPlaces(null);
    const q = placeQuery.trim();
    if (q.length < 3) { setPlaceError("short"); return; }
    startSearch(async () => {
      const res = await searchPickupPlaces(q).catch(() => ({ ok: false as const, error: "unavailable" as const }));
      if (!res.ok) { setPlaceError(res.error); return; }
      if (res.places.length === 0) { setPlaceError("none"); return; }
      // One clear match: use it straight away; several: the customer picks one.
      if (res.places.length === 1) sortFrom(res.places[0], res.places[0].label);
      else setPlaces(res.places);
    });
  };
  const findNearMe = () => {
    setLocError(null);
    setPlaces(null);
    if (!("geolocation" in navigator)) { setLocError("unavailable"); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition((p) => {
      setLocating(false);
      sortFrom({ lat: p.coords.latitude, lng: p.coords.longitude }, null);
    }, (e) => { setLocating(false); setLocError(e.code === e.PERMISSION_DENIED ? "denied" : "unavailable"); },
    { enableHighAccuracy: false, maximumAge: 300_000, timeout: 20_000 });
  };
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  const fieldError = (k: keyof FieldErrors) =>
    fieldErrors[k] ? (
      <p id={`${k}-error`} className="text-sm text-destructive">
        {t(`errors.${fieldErrors[k]}`)}
      </p>
    ) : null;

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed bg-card/70 py-16 text-center">
        <p>{t("checkoutPage.empty")}</p>
        <Button asChild>
          <Link href="/">{t("cartPage.continueShopping")}</Link>
        </Button>
      </div>
    );
  }
  if (!view || !details) {
    return loadError ? (
      <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-destructive">{t("errors.unexpected")}</p>
    ) : (
      <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
        <Skeleton className="h-96" />
        <Skeleton className="h-72" />
      </div>
    );
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    if (view.method === "partner" && !view.shop) {
      setError("invalid_pickup_point");
      return;
    }
    startTransition(async () => {
      const result = await placeOrder({
        idempotencyKey: idempotencyKey(),
        locale,
        fullName: form.fullName,
        phone: form.phone,
        fulfillment: view.method === "partner" || view.method === "collect" ? "pickup" : view.method,
        deliveryZoneId: view.method === "delivery" ? (view.zone?.id ?? undefined) : undefined,
        partnerShopId: view.method === "partner" ? (view.shop?.id ?? undefined) : undefined,
        collectShopId: view.method === "collect" ? (view.collect?.id ?? undefined) : undefined,
        addressLine: view.method === "delivery" ? form.addressLine || undefined : undefined,
        instructions: form.instructions || undefined,
        acceptTerms,
        promotionCode: promo?.code,
        paymentMethod: useWallet ? "wallet" : "bank_transfer",
        items: cartLines(),
      }).catch(() => ({ ok: false as const, error: "unexpected" as AppErrorCode }));

      if (result.ok) {
        // The cart is kept until this checkout is paid (the order page empties it then).
        pendingCheckout.set(result.orderId);
        try {
          sessionStorage.removeItem(IDEM_KEY);
        } catch {}
        router.replace(`/order-success/${result.orderId}`);
        return;
      }
      if (result.error === "login_required") {
        router.push("/account/login?next=/checkout");
        return;
      }
      if (result.error === "identity_required") {
        router.push("/account/verification?next=/checkout");
        return;
      }
      if (result.error === "idempotency_conflict") {
        try {
          sessionStorage.removeItem(IDEM_KEY);
        } catch {}
      }
      if ("fieldErrors" in result && result.fieldErrors && Object.keys(result.fieldErrors).length) {
        setFieldErrors(result.fieldErrors);
      }
      if (result.error.startsWith("promo_") || result.error === "invalid_promo_code") {
        setPromo(null);
        setPromoError({ code: result.error, detail: "detail" in result ? result.detail : undefined });
      } else setError(result.error);
      if (["out_of_stock", "product_unavailable"].includes(result.error)) refresh();
    });
  };

  const shownTotal = promo ? Math.max(100, view.totals.total - toSantim(promo.discountEtb)) : view.totals.total;
  const walletCovers = walletBalance > 0 && toSantim(walletBalance) >= shownTotal;
  const useWallet = payMethod === "wallet" && walletCovers;

  const stockError =
    error === "out_of_stock" || error === "product_unavailable" || view.problem;

  return (
    <form onSubmit={submit} noValidate className="grid items-start gap-6 lg:grid-cols-[1fr_24rem]">
      <div className="min-w-0 space-y-6">
        {items.length > 0 && notices.shop}
        {removed.length > 0 && (
          <p role="status" className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm" data-testid="soldout-removed">
            <AlertTriangle className="size-4 shrink-0" aria-hidden /> {t("cartPage.soldOutRemoved", { items: removed.filter(Boolean).join(", ") || "—" })}
          </p>
        )}
        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>{t("checkoutPage.contact")}</CardTitle>
            <p className="text-sm text-muted-foreground">{t("account.orderAs", { email })}</p>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="fullName">{t("checkout.fullName")}</Label>
              <Input id="fullName" name="fullName" autoComplete="name" required maxLength={120} value={form.fullName} onChange={set("fullName")}
                readOnly={!!defaults.fullName} className={defaults.fullName ? "bg-muted" : undefined}
                aria-invalid={!!fieldErrors.fullName} aria-describedby={fieldErrors.fullName ? "fullName-error" : undefined} />
              {fieldError("fullName")}
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="phone">{t("checkout.phone")}</Label>
              <PhoneInput id="phone" required value={form.phone} onChange={set("phone")}
                readOnly={!!defaults.phone} className={defaults.phone ? "bg-muted" : undefined}
                aria-invalid={!!fieldErrors.phone} aria-describedby={fieldErrors.phone ? "phone-error" : undefined} />
              {fieldError("phone")}
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>{t("checkoutPage.delivery")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <fieldset className="grid gap-2 sm:grid-cols-2">
              <legend className="sr-only">{t("checkout.fulfillment")}</legend>
              {details.deliveryEnabled && (
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border bg-card p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:checked]:ring-1 has-[:checked]:ring-primary">
                  <input type="radio" name="method" className="accent-[var(--primary)]" checked={view.method === "delivery"}
                    onChange={() => updatePrefs({ ...prefs, method: "delivery" })} />
                  {t("checkout.delivery")}
                </label>
              )}
              {view.collect && (
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border bg-card p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:checked]:ring-1 has-[:checked]:ring-primary sm:col-span-2" data-testid="collect-option">
                  <input type="radio" name="method" className="accent-[var(--primary)]" checked={view.method === "collect"}
                    onChange={() => updatePrefs({ ...prefs, method: "collect" })} />
                  {t("checkout.collectFromSeller")}
                </label>
              )}
              {view.pickupOk && (
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border bg-card p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:checked]:ring-1 has-[:checked]:ring-primary">
                  <input type="radio" name="method" className="accent-[var(--primary)]" checked={view.method === "pickup"}
                    onChange={() => updatePrefs({ ...prefs, method: "pickup" })} />
                  {t("checkout.pickup")}
                </label>
              )}
              {details.partnerShops.length > 0 && (
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border bg-card p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:checked]:ring-1 has-[:checked]:ring-primary sm:col-span-2">
                  <input type="radio" name="method" className="accent-[var(--primary)]" checked={view.method === "partner"}
                    onChange={() => updatePrefs({ ...prefs, method: "partner" })} />
                  {t("checkout.partnerPickup")}
                </label>
              )}
            </fieldset>

            {view.method === "delivery" ? (
              <>
                <div className="space-y-2">
                  <Label htmlFor="zone">{t("checkoutPage.deliveryCity")}</Label>
                  <select id="zone" value={view.zone?.id ?? ""} onChange={(e) => updatePrefs({ ...prefs, deliveryZoneId: e.target.value || null })}
                    aria-invalid={!!fieldErrors.deliveryZoneId}
                    className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive">
                    <option value="">{t("checkoutPage.chooseCity")}</option>
                    {details.zones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {localized(z, "name", locale)} — {formatETB(toSantim(z.fee_etb), locale)}
                      </option>
                    ))}
                  </select>
                  {fieldError("deliveryZoneId")}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="addressLine">{t("checkout.address")}</Label>
                  <Textarea id="addressLine" name="addressLine" autoComplete="street-address" rows={2} maxLength={300}
                    placeholder={t("checkoutPage.addressHint")} value={form.addressLine} onChange={set("addressLine")}
                    aria-invalid={!!fieldErrors.addressLine} />
                  {fieldError("addressLine")}
                </div>
              </>
            ) : view.method === "collect" && view.collect ? (
              <div className="space-y-1 rounded-md bg-muted p-3 text-sm" data-testid="collect-shop-details">
                <p className="font-medium">{locale === "am" && view.collect.city_am ? view.collect.city_am : view.collect.city}</p>
                <p className="text-muted-foreground">{t("checkoutPage.sellerAfterPayment")}</p>
              </div>
            ) : view.method === "partner" ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p id="partnerShop-label" className="text-sm font-medium">{t("checkoutPage.partnerShop")}</p>
                  <Button type="button" variant="outline" size="sm" onClick={findNearMe} disabled={locating} data-testid="near-me">
                    {locating ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <LocateFixed className="size-4" aria-hidden />} {t("checkoutPage.nearMe")}
                  </Button>
                </div>
                {locError && <p role="alert" className="text-xs text-destructive" data-testid="near-me-error">{t(locError === "denied" ? "checkoutPage.nearMeDenied" : "checkoutPage.nearMeUnavailable")}</p>}
                {/* Or type the area: pick-up points nearest to it first. Enter searches (not the order form's submit). */}
                <div className="flex gap-2">
                  <div className="relative min-w-0 flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                    <Input value={placeQuery} onChange={(e) => setPlaceQuery(e.target.value)} maxLength={120} enterKeyHint="search"
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); findPlace(); } }}
                      placeholder={t("checkoutPage.placeSearch")} aria-label={t("checkoutPage.placeSearch")} className="pl-9" data-testid="place-search" />
                  </div>
                  <Button type="button" variant="outline" onClick={findPlace} disabled={searching} data-testid="place-search-go">
                    {searching ? <Loader2 className="size-4 animate-spin" aria-hidden /> : t("checkoutPage.placeSearchGo")}
                  </Button>
                </div>
                {placeError && <p role="alert" className="text-xs text-destructive" data-testid="place-error">{t(`checkoutPage.place_${placeError}`)}</p>}
                {places && (
                  <ul className="divide-y overflow-hidden rounded-xl border bg-card text-sm" data-testid="place-results">
                    {places.map((pl, i) => (
                      <li key={i}>
                        <button type="button" onClick={() => { setPlaces(null); sortFrom(pl, pl.label); }}
                          className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-muted" data-testid="place-result">
                          <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden /> <span className="min-w-0">{pl.label}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {myPos && (
                  <p className="text-xs text-muted-foreground" data-testid="sorted-from">
                    {t("checkoutPage.sortedFrom", { place: placeLabel ? placeLabel.split(",").slice(0, 2).join(",") : t("checkoutPage.myLocation") })}
                  </p>
                )}
                {/* Pick-up points as tappable cards (nearest first after "Use my current location"); the chosen one shows its details. */}
                <div role="radiogroup" id="partnerShop" aria-labelledby="partnerShop-label" aria-invalid={error === "invalid_pickup_point"}
                  className="max-h-[28rem] space-y-2 overflow-y-auto p-0.5" data-testid="pickup-points">
                  {pickupShops.map((s, i) => {
                    const on = view.shop?.id === s.id;
                    const city = locale === "am" && s.city_am ? s.city_am : s.city;
                    return (
                      <label key={s.id} data-testid="pickup-point" data-value={s.id} data-selected={on || undefined}
                        className={cn("block cursor-pointer rounded-xl border bg-card p-3 text-sm transition-colors hover:border-primary/50 has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
                          on && "border-primary bg-primary/5 ring-1 ring-primary", error === "invalid_pickup_point" && !view.shop && "border-destructive")}>
                        <span className="flex items-start gap-3">
                          <input type="radio" name="partnerShop" value={s.id} checked={on} className="sr-only"
                            onChange={() => updatePrefs({ ...prefs, method: "partner", partnerShopId: s.id })} />
                          <span className={cn("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-2", on ? "border-primary" : "border-muted-foreground/40")} aria-hidden>
                            {on && <span className="size-2.5 rounded-full bg-primary" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="font-medium">{s.name}</span>
                              {myPos && i === 0 && s.away != null && <span className="rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-medium text-success" data-testid="pickup-nearest">{t("checkoutPage.nearest")}</span>}
                            </span>
                            <span className="block text-muted-foreground">{city}{s.away != null && <> · <span data-testid="pickup-away">{t("checkoutPage.kmAway", { km: s.away < 10 ? s.away.toFixed(1) : Math.round(s.away) })}</span></>}</span>
                          </span>
                          <span className="shrink-0 font-medium tabular-nums" data-testid="pickup-fee">{formatETB(toSantim(s.fee_etb), locale)}</span>
                        </span>
                        {on && view.shop && (
                          <span className="mt-2 block space-y-1 border-t pt-2 pl-8" data-testid="partner-shop-details">
                            {view.shop.km != null && <span className="block text-muted-foreground" data-testid="pickup-distance">{t("checkoutPage.deliveryDistance", { km: view.shop.km })}</span>}
                            <span className="block">{view.shop.address_line}</span>
                            {view.shop.landmark && <span className="block text-muted-foreground">{t("checkoutPage.landmark")}: {view.shop.landmark}</span>}
                            {view.shop.opening_hours && <span className="block text-muted-foreground">{t("checkoutPage.openingHours")}: {view.shop.opening_hours}</span>}
                            <span className="block"><a href={`tel:${view.shop.phone}`} className="text-primary hover:underline">{view.shop.phone}</a>
                              {view.shop.map_url && <> · <a href={view.shop.map_url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{t("checkoutPage.openMap")}</a></>}</span>
                          </span>
                        )}
                      </label>
                    );
                  })}
                  {pickupShops.length === 0 && <p className="rounded-2xl border border-dashed bg-card/70 p-4 text-center text-sm text-muted-foreground">{t("checkoutPage.choosePartner")}</p>}
                </div>
              </div>
            ) : (
              <p className="rounded-md bg-muted p-3 text-sm">{t("checkoutPage.pickupInfo", { address: shopAddress })}</p>
            )}
            <div className="space-y-2">
              <Label htmlFor="instructions">{t("checkout.instructions")}</Label>
              <Textarea id="instructions" name="instructions" rows={2} maxLength={500} value={form.instructions} onChange={set("instructions")} />
              {fieldError("instructions")}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="rounded-2xl lg:sticky lg:top-32">
        <CardHeader>
          <CardTitle>{t("checkoutPage.summary")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <ul className="space-y-2 text-sm">
            {view.lines.map(({ item, product }) => (
              <li key={item.productId} className="flex justify-between gap-3">
                <span className="min-w-0">
                  {product ? localized(product, "name", locale) : t("cartPage.unavailable")} <span className="text-muted-foreground">× {item.quantity}</span>
                </span>
                {product && <span className="shrink-0 tabular-nums">{formatETB(toSantim(product.unit_price_etb * item.quantity), locale)}</span>}
              </li>
            ))}
          </ul>
          <Separator />
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">{t("cart.subtotal")}</dt>
              <dd className="tabular-nums">{formatETB(view.totals.subtotal, locale)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">{t("cart.delivery")}</dt>
              <dd className="tabular-nums">
                {view.method === "pickup" || view.method === "collect" || view.totals.freeDeliveryApplied ? t("cart.freeDelivery") : view.zone ? formatETB(view.totals.deliveryFee, locale) : "—"}
                {view.method !== "pickup" && view.method !== "collect" && view.zone && view.stops > 1 && !view.totals.freeDeliveryApplied && (
                  <span className="block text-xs text-muted-foreground" data-testid="extra-stops">{t("cart.extraStops", { places: view.stops })}</span>
                )}
                {view.method !== "pickup" && view.method !== "collect" && view.zone && view.totals.deliveryDiscountPercent > 0 && (
                  <span className="block text-xs text-success" data-testid="delivery-discount">{t("cart.deliveryDiscount", { percent: view.totals.deliveryDiscountPercent })}</span>
                )}
              </dd>
            </div>
            {promo && (
              <div className="flex justify-between text-success">
                <dt>{t("checkoutPage.discount")} ({promo.code})</dt>
                <dd className="tabular-nums">−{formatETB(santim(Math.min(toSantim(promo.discountEtb), view.totals.total - 100)), locale)}</dd>
              </div>
            )}
            <div className="flex justify-between border-t pt-3 text-base font-semibold">
              <dt>{t("cart.total")}</dt>
              <dd className="tabular-nums">
                {formatETB(promo ? santim(Math.max(100, view.totals.total - toSantim(promo.discountEtb))) : view.totals.total, locale)}
              </dd>
            </div>
          </dl>

          <div className="space-y-2">
            {promo ? (
              <p className="flex items-center justify-between gap-2 rounded-md bg-success/10 p-2 text-sm text-success">
                <span className="flex items-center gap-1.5"><Tag className="size-4 shrink-0" aria-hidden />
                  {t("checkoutPage.promoApplied", { title: promo.title[locale] || promo.title.en, code: promo.code })}</span>
                <Button type="button" variant="ghost" size="sm" onClick={() => setPromo(null)} aria-label={t("checkoutPage.promoRemove")}>
                  <X className="size-4" />
                </Button>
              </p>
            ) : (
              <div className="flex gap-2">
                <Label htmlFor="promo" className="sr-only">{t("checkoutPage.promoCode")}</Label>
                <Input id="promo" value={promoInput} onChange={(e) => setPromoInput(e.target.value)} placeholder={t("checkoutPage.promoCode")}
                  maxLength={30} autoComplete="off" autoCapitalize="characters" className="uppercase placeholder:normal-case"
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyPromo(); } }}
                  aria-invalid={!!promoError} aria-describedby={promoError ? "promo-error" : undefined} />
                <Button type="button" variant="outline" onClick={applyPromo} disabled={promoPending || !promoInput.trim()}>
                  {promoPending && <Loader2 className="animate-spin" />} {t("checkoutPage.promoApply")}
                </Button>
              </div>
            )}
            {promoError && (
              <p id="promo-error" role="alert" className="text-sm text-destructive">
                {t(`errors.${promoError.code}`)}
                {promoError.code === "promo_min_order" && promoError.detail && ` ${t("checkoutPage.promoMinOrder", { amount: formatETB(toSantim(Number(promoError.detail)), locale) })}`}
              </p>
            )}
          </div>

          {stockError && (
            <p className="flex gap-2 rounded-md bg-destructive/5 p-3 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                {t("checkoutPage.fixCart")}{" "}
                <Link href="/cart" className="font-medium underline">{t("checkoutPage.backToCart")}</Link>
              </span>
            </p>
          )}
          {error && !stockError && (
            <p role="alert" className="flex gap-2 rounded-md bg-destructive/5 p-3 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {t(`errors.${error}`)}
            </p>
          )}

          {(walletEnabled || walletBalance > 0) && (
            <fieldset className="space-y-2" data-testid="pay-method">
              <legend className="mb-1 text-sm font-medium">{t("checkout.paymentMethod")}</legend>
              <label className="flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5">
                <input type="radio" name="pay" className="mt-0.5 accent-[var(--primary)]" checked={!useWallet} onChange={() => setPayMethod("bank_transfer")} />
                {t("wallet.bankTransfer")}
              </label>
              <label className={cn("flex items-start gap-2 rounded-md border p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5", walletCovers ? "cursor-pointer" : "opacity-60")}>
                <input type="radio" name="pay" className="mt-0.5 accent-[var(--primary)]" checked={useWallet} disabled={!walletCovers} onChange={() => setPayMethod("wallet")} />
                <span>
                  <span className="block font-medium">{t("wallet.payWith")}</span>
                  <span className="block text-xs text-muted-foreground">
                    {walletCovers ? t("wallet.payWithHint", { amount: formatETB(toSantim(walletBalance), locale) }) : t("wallet.notEnough", { amount: formatETB(toSantim(walletBalance), locale) })}
                  </span>
                  {!walletCovers && (
                    <Link href="/account/wallet/top-up" target="_blank" className="mt-1 inline-block text-xs font-medium text-primary underline" data-testid="checkout-topup">{t("wallet.topUp")}</Link>
                  )}
                </span>
              </label>
            </fieldset>
          )}
          <p className="text-xs">
            <Link href="/kb/paying" target="_blank" rel="noopener" className="text-primary underline">{t("kb.howToPay")}</Link>
          </p>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={acceptTerms} onChange={(e) => setAcceptTerms(e.target.checked)} required
              className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]" aria-describedby={error === "terms_required" ? "terms-error" : undefined} />
            <span>
              {t.rich("checkoutPage.acceptTerms", {
                terms: (chunks) => <Link href="/terms" className="underline" target="_blank">{chunks}</Link>,
              })}
            </span>
          </label>
          <Button type="submit" size="lg" className="w-full" disabled={pending || view.problem || !acceptTerms}>
            {pending ? <Loader2 className="animate-spin" /> : <Lock />}
            {pending ? t("checkoutPage.placing") : t("checkout.placeOrder")}
          </Button>
        </CardContent>
      </Card>
    </form>
  );
}
