import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, Panel, SubTabs, Table, Td, fieldClass, pickTab } from "@/components/admin/ui";
import { UserIdLink } from "@/components/admin/user-id";
import { DeliverySettings } from "@/components/admin/delivery-settings";
import { CourierMap, type MapRoute } from "@/components/admin/courier-map";
import { roadRoute } from "@/lib/geo/route";
import { Badge } from "@/components/ui/badge";
import { saveTripPay, setAutoAssign, uploadRingtone } from "@/lib/admin/courier-admin-actions";
import { saveCourierDispatch, saveOrderFlow } from "@/lib/admin/order-actions";
import { assignCourier } from "@/lib/admin/order-actions";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { formatETB, toSantim } from "@/lib/money";
import { publicImageUrl } from "@/lib/storage";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Couriers & delivery" };
const etb = (n: number | string | null | undefined) => formatETB(toSantim(Number(n ?? 0)));
const VEHICLE: Record<string, string> = { on_foot: "On foot", bicycle: "Bicycle", motorcycle: "Motorcycle", car: "Car", three_wheeler: "Three-wheeler" };

/**
 * Shop ↔ couriers: who is online now (and for which cities), Dispatch (paid delivery orders waiting,
 * couriers available for the order's city first), the couriers and the ringtone (courier orders Excel: Excel exports).
 */
export default async function CouriersPage({ searchParams }: PageProps<"/admin/couriers">) {
  const ctx = await requirePermission("couriers.manage", "orders.manage");
  const canDispatch = ctx.permissions.has("orders.manage");
  const canManage = ctx.permissions.has("couriers.manage");
  const supabase = await createSupabaseServerClient();
  const [{ data: couriers }, { data: waiting }, { data: setting }, { data: flowData }, { data: locs }] = await Promise.all([
    supabase.rpc("admin_couriers"),
    canDispatch ? supabase.rpc("admin_dispatch_orders") : Promise.resolve({ data: [] }),
    canManage ? supabase.from("website_settings").select("value").eq("key", "courier").maybeSingle() : Promise.resolve({ data: null }),
    supabase.rpc("order_flow_settings"),
    canManage ? supabase.rpc("admin_courier_locations") : Promise.resolve({ data: [] }),
  ]);
  const flow = (flowData ?? {}) as { ring_minutes?: number; shop_accept_hours?: number; idle_priority_minutes?: number; location_fresh_minutes?: number; radius_km?: number };
  const locOf = new Map((locs ?? []).map((l) => [l.courier_id, l]));
  const list = couriers ?? [];
  const active = list.filter((c) => c.is_active);
  const online = active.filter((c) => c.on_duty);
  const TABS = [
    ...(canDispatch ? [{ key: "dispatch", label: "Dispatch", count: (waiting ?? []).length, alert: true }] : []),
    ...(canManage ? [{ key: "map", label: "Map" }] : []),
    { key: "couriers", label: "Couriers" },
    ...(canManage ? [{ key: "ringtone", label: "Ringtone" }] : []),
    ...(ctx.role === "super_admin" ? [{ key: "trips", label: "Trip pay" }] : []),
    ...(ctx.permissions.has("settings.manage") ? [{ key: "delivery", label: "Delivery settings" }] : []),
  ];
  const tab = pickTab(TABS, (await searchParams).tab);
  const ringtone = (setting?.value as { ringtone_path?: string } | null)?.ringtone_path ?? null;
  const autoAssign = (setting?.value as { auto_assign?: boolean } | null)?.auto_assign !== false;
  const ringUrl = ringtone ? publicImageUrl("app-sounds", ringtone) : null;
  const trip = ((setting?.value as { trip?: Record<string, unknown> } | null)?.trip ?? {}) as { enabled?: boolean; window_minutes?: number; same_city?: boolean; extra_pct?: number; min_extra_etb?: number };

  return (
    <>
      <PageHeader title="Couriers & delivery" description="Who is online and where, give paid delivery orders to couriers near the shop, and pay them the delivery fee (after Abiye's commission) per delivered order." />

      <section className="mb-5 rounded-xl border bg-card p-4" data-testid="online-couriers">
        <h2 className="mb-2 text-sm font-medium">Online now <span className="text-muted-foreground">({online.length} of {active.length})</span></h2>
        {online.length === 0 ? <p className="text-sm text-muted-foreground">No courier is on duty right now.</p> : (
          <ul className="flex flex-wrap gap-2">
            {online.map((c) => (
              <li key={c.id} className="rounded-lg border bg-success/5 px-3 py-2 text-sm">
                <span className="font-medium">● {c.full_name}</span> <span className="font-mono text-xs text-muted-foreground">{c.member_id}</span>
                <span className="block text-xs text-muted-foreground">{VEHICLE[c.vehicle ?? ""] ?? "no vehicle"} · {c.active_deliveries} active</span>
                {c.on_duty_since && <span className="block text-xs text-muted-foreground">since {formatDateTime(c.on_duty_since, "en")}</span>}
                {canManage && (() => {
                  const l = locOf.get(c.id);
                  return l?.lat != null && l.lng != null ? (
                    <a href={`https://www.google.com/maps/search/?api=1&query=${l.lat},${l.lng}`} target="_blank" rel="noopener noreferrer"
                      className={`block text-xs hover:underline ${l.fresh ? "text-primary" : "text-muted-foreground"}`} data-testid="courier-location">
                      📍 {l.fresh ? "location" : "old location"} · {formatDateTime(l.located_at ?? "", "en")}</a>
                  ) : <span className="block text-xs text-warning" data-testid="courier-no-location">no location (app closed or location off)</span>;
                })()}
              </li>
            ))}
          </ul>
        )}
      </section>

      <SubTabs base="/admin/couriers" tabs={TABS} active={tab} />

      {tab === "dispatch" && canDispatch && (
        <Panel title="Waiting for a courier" actions={canManage ? (
          <ActionForm action={setAutoAssign} hidden={{ on: autoAssign ? "false" : "true" }} submitLabel={autoAssign ? "Auto-assign: ON (switch off)" : "Auto-assign: OFF (switch on)"}
            size="sm" variant={autoAssign ? "outline" : "default"} className="space-y-0" />
        ) : undefined}>
          <p className="mb-2 text-sm" data-testid="auto-assign-note">{autoAssign
            ? "Once every shop has accepted a paid order, couriers on duty for the order's city are rung one by one: free couriers first, then any courier idle too long, then the nearest to the shop (from the courier app's location); a courier who declines or does not answer in time is skipped. Orders listed here have no courier yet — when nobody accepts, couriers for that city also see them in their app and can take them."
            : "Automatic assignment is off: give each paid order to a courier here."}</p>
          <p className="mb-3 text-sm text-muted-foreground">Paid delivery orders without a courier (or back after “couldn’t deliver” / declined). For each order, couriers on duty for that city are listed first (●).</p>
          {(waiting ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Nothing waiting — every paid delivery order has a courier.</p> : (
            <ul className="divide-y" data-testid="dispatch-list">
              {(waiting ?? []).map((o) => {
                const forCity = active.filter((c) => c.on_duty);
                const others = active.filter((c) => !forCity.includes(c));
                return (
                  <li key={o.order_id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                    <div className="min-w-0 flex-1">
                      <Link href={`/admin/orders/${o.order_id}`} className="font-mono font-semibold text-primary hover:underline">{o.order_number}</Link>
                      <span className="ml-2 text-muted-foreground">{o.partner_shop ? <Badge variant="outline" className="mr-1">to partner shop {o.partner_shop}</Badge> : null}{o.city}{o.address_line ? ` — ${o.address_line}` : ""} · {o.items} item(s) · {etb(o.total_etb)}</span>
                      <span className="block text-xs text-muted-foreground">Courier pay {etb(o.courier_pay_etb)}{Number(o.delivery_fee_etb) < Number(o.courier_pay_etb) ? ` (customer paid ${etb(o.delivery_fee_etb)} after the bigger-purchase discount)` : ""}
                        {o.paid_at ? ` · paid ${formatDateTime(o.paid_at, "en")}` : ""}</span>
                      {o.fail_reason && <span className="block text-xs text-destructive">Last try failed ({o.delivery_attempts}×): {o.fail_reason}</span>}
                      <span className={`block text-xs ${forCity.length ? "text-success" : "text-destructive"}`}>{forCity.length ? `${forCity.length} courier(s) on duty (rung by distance to the shop)` : "No courier on duty"}</span>
                    </div>
                    <ActionForm action={assignCourier} hidden={{ orderId: o.order_id }} submitLabel="Assign" size="sm" className="flex items-center gap-2 space-y-0">
                      <select name="courier" required defaultValue={o.courier_id ?? ""} className={`${fieldClass} h-8 w-64`} aria-label={`Courier for ${o.order_number}`}>
                        <option value="">Choose a courier…</option>
                        {forCity.length > 0 && <optgroup label="On duty">{forCity.map((c) => <option key={c.id} value={c.id}>● {c.full_name} · {c.member_id} · {c.active_deliveries} active</option>)}</optgroup>}
                        <optgroup label="Other couriers">{others.map((c) => <option key={c.id} value={c.id}>{c.on_duty ? "● " : "○ "}{c.full_name} · {c.member_id}</option>)}</optgroup>
                      </select>
                    </ActionForm>
                  </li>
                );
              })}
            </ul>
          )}
          {active.length === 0 && <p className="mt-2 text-xs text-muted-foreground">No couriers yet: Users → Couriers → Add new.</p>}
        </Panel>
      )}
      {tab === "dispatch" && canDispatch && (
        <Panel title="Order timing" className="mt-5">
          <ActionForm action={saveOrderFlow} submitLabel="Save timing" className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" >
            <label className="text-sm">Courier ring time (minutes)
              <input name="ringMinutes" type="number" min={1} max={30} required defaultValue={flow.ring_minutes ?? 5} className={`${fieldClass} mt-1`} data-testid="ring-minutes" />
            </label>
            <label className="text-sm">Shops must accept within (hours)
              <input name="acceptHours" type="number" min={1} max={72} required defaultValue={flow.shop_accept_hours ?? 6} className={`${fieldClass} mt-1`} data-testid="accept-hours" />
            </label>
          </ActionForm>
          <p className="mt-2 text-xs text-muted-foreground">Each courier is rung this long before the next one is rung. A shop that has not accepted in time is reported to the Operations Telegram group (order, shop and customer details).</p>
        </Panel>
      )}
      {tab === "dispatch" && canDispatch && (
        <Panel title="Which courier is rung first" className="mt-5">
          <ActionForm action={saveCourierDispatch} submitLabel="Save" className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
            <label className="text-sm">Idle too long after (minutes, 0 = off)
              <input name="idleMinutes" type="number" min={0} max={600} required defaultValue={flow.idle_priority_minutes ?? 45} className={`${fieldClass} mt-1`} data-testid="idle-minutes" />
            </label>
            <label className="text-sm">A courier&apos;s location counts for (minutes)
              <input name="freshMinutes" type="number" min={1} max={120} required defaultValue={flow.location_fresh_minutes ?? 10} className={`${fieldClass} mt-1`} data-testid="fresh-minutes" />
            </label>
            <label className="text-sm">Ring couriers within (km of the shop)
              <input name="radiusKm" type="number" min={1} max={200} step="0.5" required defaultValue={flow.radius_km ?? 10} className={`${fieldClass} mt-1`} data-testid="radius-km" />
            </label>
          </ActionForm>
          <p className="mt-2 text-xs text-muted-foreground">Couriers start work in the courier app with their phone&apos;s location (no cities to choose). Only couriers within the distance above of the shop(s) the order is collected from are rung; if a shop has no saved location, every courier on duty can be rung. Order: free couriers first; then couriers who have had no delivery for longer than the idle time (longest waiting first); then the nearest to the shop, in a straight line from the courier&apos;s last location (the courier app sends it while on duty). Couriers whose location is older than the second number count as &ldquo;far&rdquo;. Shops set their location in the Business app (Shop settings), or you set it under Partner shops.</p>
        </Panel>
      )}

      {tab === "map" && canManage && <MapTab locs={locs ?? []} />}

      {tab === "couriers" && (
        <Table scroll head={["User ID", "Name", "Status", "Location", "Vehicle", "Now", "This month", ...(canManage ? ["To pay"] : []), "Last delivery"]} empty="No couriers yet (App users → Add app user).">
          {list.map((c) => (
            <tr key={c.id} data-testid="courier-row">
              <Td><UserIdLink id={c.member_id} />{ctx.permissions.has("app_users.manage") && <Link href={`/admin/app-users/${c.id}`} className="block text-xs text-primary underline">Account</Link>}</Td>
              <Td>{canManage ? <Link href={`/admin/couriers/${c.id}`} className="text-primary hover:underline">{c.full_name}</Link> : c.full_name}</Td>
              <Td>{!c.is_active ? <Badge variant="secondary">deactivated</Badge> : c.on_duty ? <Badge variant="success">online</Badge> : <Badge variant="outline">offline</Badge>}</Td>
              <Td className="max-w-[14rem] text-xs">{!c.on_duty ? "—" : !locOf.get(c.id)?.located_at ? <span className="text-warning">no location</span> : locOf.get(c.id)?.fresh ? <span className="text-success">tracked</span> : <span className="text-warning">old location</span>}</Td>
              <Td className="text-sm">{VEHICLE[c.vehicle ?? ""] ?? <span className="text-destructive">no vehicle</span>}{c.plate_number ? ` · ${c.plate_number}` : ""}</Td>
              <Td className="tabular-nums">{c.active_deliveries}</Td>
              <Td className="text-sm tabular-nums">{c.delivered_month} delivered{c.failed_month ? ` · ${c.failed_month} failed` : ""}{c.declined_month ? ` · ${c.declined_month} declined` : ""}</Td>
              {canManage && <Td className="tabular-nums font-medium">{etb(c.unpaid_etb)}</Td>}
              <Td className="text-xs text-muted-foreground">{c.last_delivered_at ? formatDateTime(c.last_delivered_at, "en") : "—"}</Td>
            </tr>
          ))}
        </Table>
      )}

      {tab === "trips" && ctx.role === "super_admin" && (
        <Panel title="Trip pay (several orders in one trip)" className="max-w-2xl">
          <p className="mb-3 text-sm text-muted-foreground">When a courier carries several orders in one trip, the first order pays the full city price and each extra order a share of it. Only the courier&apos;s pay changes — customers always pay the normal delivery fee. Each extra order shows the reason in the courier app.</p>
          <ActionForm action={saveTripPay} submitLabel="Save" className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="enabled" defaultChecked={trip.enabled === true} className="size-4 accent-[var(--primary)]" data-testid="trip-enabled" /> Use trip pay</label>
            <label className="block text-sm">Same trip = picked up within (minutes)<input name="window_minutes" type="number" min={5} max={240} required defaultValue={trip.window_minutes ?? 30} className={`${fieldClass} mt-1 block`} /></label>
            <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="same_city" defaultChecked={trip.same_city !== false} className="size-4 accent-[var(--primary)]" /> Only orders to the same city</label>
            <label className="block text-sm">Each extra order pays (% of the city price)<input name="extra_pct" type="number" min={0} max={100} required defaultValue={trip.extra_pct ?? 50} className={`${fieldClass} mt-1 block`} data-testid="trip-pct" /></label>
            <label className="block text-sm">But at least (ETB per extra order)<input name="min_extra_etb" type="number" min={0} step="0.01" required defaultValue={trip.min_extra_etb ?? 0} className={`${fieldClass} mt-1 block`} /></label>
          </ActionForm>
          <p className="mt-3 text-xs text-muted-foreground">Example: city price 200 ETB, 40 %, at least 60 ETB → 3 orders in one trip pay 200 + 80 + 80 = 360 ETB instead of 600. Applies to deliveries completed after you save.</p>
        </Panel>
      )}
      {tab === "delivery" && ctx.permissions.has("settings.manage") && <DeliverySettings superAdmin={ctx.role === "super_admin"} />}
      {tab === "ringtone" && canManage && (
        <Panel title="Ringtone for new deliveries" className="max-w-lg">
          <p className="mb-3 text-sm text-muted-foreground">The courier app rings when a delivery is assigned (while the app is open), until the courier taps it. Upload your own sound (MP3, OGG, WAV or M4A, max 2 MB), or keep the built-in ring.</p>
          {ringUrl ? (
            <div className="mb-3 space-y-2">
              <audio controls src={ringUrl} className="w-full" data-testid="ringtone-player" />
              <ActionForm action={uploadRingtone} hidden={{ remove: "1" }} submitLabel="Remove (use the built-in ring)" variant="outline" size="sm" />
            </div>
          ) : <p className="mb-3 text-sm">Now: built-in ring.</p>}
          <ActionForm action={uploadRingtone} submitLabel="Upload ringtone">
            <input name="file" type="file" required accept="audio/mpeg,audio/ogg,audio/wav,audio/mp4,.mp3,.ogg,.wav,.m4a" aria-label="Ringtone file" className={fieldClass} />
          </ActionForm>
        </Panel>
      )}

    </>
  );
}

/** Couriers on duty on a map (last location from the courier app) with the shops' saved locations and each courier's way to the shops they still collect from. */
async function MapTab({ locs }: { locs: { courier_id: string; member_id: string; full_name: string; lat: number | null; lng: number | null; accuracy_m: number | null; located_at: string | null; fresh: boolean; active: number }[] }) {
  const supabase = await createSupabaseServerClient();
  const [{ data: shops }, { data: legs }] = await Promise.all([
    supabase.from("partner_shops").select("id, name, lat, lng, location_label").eq("is_active", true).not("lat", "is", null).not("lng", "is", null),
    supabase.rpc("admin_courier_routes"),
  ]);
  const placed = locs.filter((l) => l.lat != null && l.lng != null && l.located_at);
  const missing = locs.filter((l) => !placed.includes(l));
  const byId = new Map(placed.map((l) => [l.courier_id, l]));
  // One line per courier and shop (several orders from the same shop share it); at most 40 routes.
  const pairs = new Map<string, { courierId: string; courier: string; memberId: string; shop: string; to: { lat: number; lng: number }; from: { lat: number; lng: number }; orders: string[]; km: number | null }>();
  for (const g of legs ?? []) {
    const c = byId.get(g.courier_id);
    if (!c) continue;
    const key = `${g.courier_id}:${g.shop_id}`;
    const have = pairs.get(key);
    if (have) { have.orders.push(g.order_number); continue; }
    if (pairs.size >= 40) continue;
    pairs.set(key, { courierId: g.courier_id, courier: c.full_name, memberId: c.member_id, shop: g.shop_name, to: { lat: Number(g.shop_lat), lng: Number(g.shop_lng) },
      from: { lat: Number(c.lat), lng: Number(c.lng) }, orders: [g.order_number], km: g.distance_km == null ? null : Number(g.distance_km) });
  }
  const routes: MapRoute[] = await Promise.all([...pairs.values()].map(async (p) => {
    const road = await roadRoute(p.from, p.to);
    return { courierId: p.courierId, courier: p.courier, memberId: p.memberId, shop: p.shop, orders: p.orders,
      points: road?.points ?? [[p.from.lat, p.from.lng], [p.to.lat, p.to.lng]], road: !!road, km: road?.km ?? p.km, minutes: road?.minutes ?? null };
  }));
  return (
    <div className="space-y-3">
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" data-testid="courier-map-legend">
        <span><span className="mr-1 inline-block size-3 rounded-full bg-[#16a34a] align-middle" />free</span>
        <span><span className="mr-1 inline-block size-3 rounded-full bg-[#f59e0b] align-middle" />on a delivery</span>
        <span><span className="mr-1 inline-block size-3 rounded-full bg-[#9ca3af] align-middle" />old location</span>
        <span><span className="mr-1 inline-block size-3 rounded-sm bg-[#2563eb] align-middle" />shop</span>
        <span><span className="mr-1 inline-block h-1 w-5 rounded bg-[#7c3aed] align-middle" />way to the shop</span>
        <span className="text-xs text-muted-foreground">Updates every 30 seconds. Couriers send their location while the courier app is open and they are on duty.</span>
      </p>
      <CourierMap
        couriers={placed.map((l) => ({ id: l.courier_id, name: l.full_name, memberId: l.member_id, lat: Number(l.lat), lng: Number(l.lng), fresh: l.fresh, active: Number(l.active), at: l.located_at!, accuracy: l.accuracy_m }))}
        shops={(shops ?? []).map((s) => ({ id: s.id, name: s.name, lat: Number(s.lat), lng: Number(s.lng), label: s.location_label }))}
        routes={routes} />
      <p className="text-sm" data-testid="courier-map-count">{placed.length} courier(s) on the map · {(shops ?? []).length} shop(s) with a location · {routes.length} on the way to a shop</p>
      {missing.length > 0 && (
        <p className="text-sm text-warning" data-testid="courier-map-missing">On duty without a location (app closed or location off): {missing.map((m) => `${m.full_name} (${m.member_id})`).join(", ")}</p>
      )}
      {routes.length > 0 && (
        <Panel title="On the way to the shop">
          <Table scroll head={["Courier", "Shop", "Order(s)", "Distance", "Time"]}>
            {routes.map((r) => (
              <tr key={`${r.courierId}:${r.shop}`} data-testid="courier-route-row">
                <Td>{r.courier} <span className="text-xs text-muted-foreground">· {r.memberId}</span></Td>
                <Td>{r.shop}</Td>
                <Td className="text-sm">{r.orders.join(", ")}</Td>
                <Td className="tabular-nums"><span data-testid="courier-route-km">{r.km != null ? `${r.km} km` : "—"}</span>{r.road ? "" : <span className="block text-xs text-muted-foreground">straight line</span>}</Td>
                <Td className="tabular-nums">{r.minutes != null ? `~${r.minutes} min` : "—"}</Td>
              </tr>
            ))}
          </Table>
          <p className="mt-2 text-xs text-muted-foreground">Road distance and driving time from OpenStreetMap when found; otherwise a straight line. The line disappears once the courier has collected from the shop.</p>
        </Panel>
      )}
    </div>
  );
}
