import { ActionForm } from "@/components/admin/action-form";
import { Field, Panel } from "@/components/admin/ui";
import { Input } from "@/components/ui/input";
import { saveDeliveryDiscounts, saveDeliveryPricing, saveDeliveryZone, saveSettings } from "@/lib/admin/settings-actions";
import { amOnly } from "@/lib/admin/am-only";
import { getSiteSettings } from "@/lib/catalog/settings";
import type { Database } from "@/lib/supabase/database.types";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type Zone = Database["public"]["Tables"]["delivery_zones"]["Row"];

/** Delivery settings (settings.manage): home delivery / pickup, payment window, bigger-purchase discount, cities & fees. Shown under Couriers & delivery. */
export async function DeliverySettings({ superAdmin }: { superAdmin: boolean }) {
  const [s, supabase] = await Promise.all([getSiteSettings(), createSupabaseServerClient()]);
  return <DeliveryTab s={s} supabase={supabase} superAdmin={superAdmin} />;
}

function ZoneFields({ z }: { z?: Zone }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
      <Field label="City (English)" className="lg:col-span-2"><Input name="name_en" required defaultValue={z?.name_en} maxLength={80} /></Field>
      <Field label="City (Amharic)" className="lg:col-span-2" hint="Optional"><Input name="name_am" defaultValue={amOnly(z?.name_en, z?.name_am)} maxLength={80} lang="am" /></Field>
      <Field label="Fee (ETB)"><Input name="fee_etb" type="number" min={0} step="0.01" required defaultValue={z?.fee_etb} /></Field>
      <Field label="Estimate"><Input name="estimated_days" defaultValue={z?.estimated_days ?? ""} placeholder="1–2 days" maxLength={40} /></Field>
      <Field label="Order"><Input name="sort_order" type="number" min={0} max={100000} defaultValue={z?.sort_order ?? 0} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_active" defaultChecked={z?.is_active ?? true} className="size-4 accent-[var(--primary)]" /> Available</label>
    </div>
  );
}

async function DeliveryTab({ s, supabase, superAdmin }: { s: Awaited<ReturnType<typeof getSiteSettings>>; supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>; superAdmin: boolean }) {
  const [{ data: zones }, { data: pricingData }] = await Promise.all([supabase.from("delivery_zones").select("*").order("sort_order"), supabase.rpc("admin_delivery_pricing")]);
  const pr = (pricingData ?? {}) as { enabled?: boolean; base_etb?: number; per_km_etb?: number; min_etb?: number; max_etb?: number | null; road_factor?: number; commission_pct?: number };
  const steps = s.delivery.delivery_discounts ?? [];
  const on = (zones ?? []).filter((z) => z.is_active);
  const off = (zones ?? []).filter((z) => !z.is_active);
  return (
    <div className="space-y-6">
      <Panel title="Fulfillment & payment window">
        <ActionForm action={saveSettings} hidden={{ key: "delivery" }} submitLabel="Save">
          <div className="flex flex-wrap gap-6 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" name="delivery_enabled" defaultChecked={s.delivery.delivery_enabled} className="size-4 accent-[var(--primary)]" data-testid="home-delivery" /> Home delivery to the customer&apos;s address (off: customers choose a pick-up shop)</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="pickup_enabled" defaultChecked={s.delivery.pickup_enabled} className="size-4 accent-[var(--primary)]" /> Shop pickup available</label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Free delivery from (ETB)" hint="Empty = never free"><Input name="free_delivery_threshold_etb" type="number" min={0} step="0.01" defaultValue={s.delivery.free_delivery_threshold_etb ?? ""} /></Field>
            <Field label="Payment window (minutes)" hint="Unpaid orders are released after this and their stock is free for the next buyer (first to pay gets it)"><Input name="payment_window_minutes" type="number" min={5} max={10080} required defaultValue={s.delivery.payment_window_minutes ?? 30} /></Field>
          </div>
        </ActionForm>
      </Panel>
      <Panel title="Delivery price by distance & Abiye's commission">
        <p className="mb-3 text-sm text-muted-foreground">The customer collects the order at a pick-up shop. The delivery fee is: base + price per km × the distance from the selling shop (the farthest one, if several) to the pick-up shop, kept between the minimum and maximum. The distance is the straight line × the road factor (roads are longer than a straight line). If a shop has no saved location, that pick-up shop&apos;s city price is used. Abiye keeps the commission % of every delivery fee; the courier earns the rest. Changes apply to new orders.</p>
        {superAdmin ? (
          <ActionForm action={saveDeliveryPricing} submitLabel="Save prices" className="space-y-3">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={pr.enabled === true} className="size-4 accent-[var(--primary)]" data-testid="pricing-enabled" /> Price by distance</label>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Base (ETB)"><Input name="base_etb" type="number" min={0} step="0.01" required defaultValue={pr.base_etb ?? 50} data-testid="pricing-base" /></Field>
              <Field label="Per km (ETB)"><Input name="per_km_etb" type="number" min={0} step="0.01" required defaultValue={pr.per_km_etb ?? 12} data-testid="pricing-km" /></Field>
              <Field label="Road factor" hint="1.3 = roads 30 % longer than a straight line"><Input name="road_factor" type="number" min={1} max={3} step="0.05" required defaultValue={pr.road_factor ?? 1.3} /></Field>
              <Field label="Minimum fee (ETB)"><Input name="min_etb" type="number" min={0} step="0.01" required defaultValue={pr.min_etb ?? 0} data-testid="pricing-min" /></Field>
              <Field label="Maximum fee (ETB)" hint="Empty = no maximum"><Input name="max_etb" type="number" min={1} step="0.01" defaultValue={pr.max_etb ?? ""} data-testid="pricing-max" /></Field>
              <Field label="Abiye's commission (%)" hint="Of each delivery fee; the courier earns the rest"><Input name="commission_pct" type="number" min={0} max={100} step="0.5" required defaultValue={pr.commission_pct ?? 0} data-testid="pricing-commission" /></Field>
            </div>
          </ActionForm>
        ) : (
          <p className="text-sm" data-testid="pricing-view">{pr.enabled ? `${pr.base_etb} ETB + ${pr.per_km_etb} ETB per km (min ${pr.min_etb} ETB${pr.max_etb != null ? `, max ${pr.max_etb} ETB` : ""}, road factor ${pr.road_factor})` : "Off — each pick-up shop's city price."} · Abiye&apos;s commission {pr.commission_pct ?? 0} % <span className="text-muted-foreground">(set by the Super Admin)</span></p>
        )}
        <p className="mt-3 text-xs text-muted-foreground">Example: 50 ETB + 12 ETB/km, shops 4 km apart (× 1.3 = 5.2 km) → 50 + 62.40 = 112 ETB; with 15 % commission the courier earns 95.20 ETB.</p>
      </Panel>
      <Panel title="Delivery discount for bigger purchases">
        <p className="mb-3 text-sm text-muted-foreground">The bigger the purchase (before any promo code), the lower the delivery fee the customer pays — e.g. from 5,000 ETB 10 % off, from 10,000 ETB 30 % off (a 1,000 ETB delivery becomes 900, then 700). The courier still earns the full delivery price (minus Abiye&apos;s commission).</p>
        {superAdmin ? (
          <ActionForm action={saveDeliveryDiscounts} submitLabel="Save discounts" className="space-y-2">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-16 text-muted-foreground">Step {i + 1}</span> purchase from
                <Input name={`amount_${i}`} type="number" min={1} step="0.01" defaultValue={steps[i]?.min_amount_etb ?? ""} className="w-32" aria-label={`Step ${i + 1}: purchase amount (ETB)`} /> ETB:
                <Input name={`pct_${i}`} type="number" min={1} max={100} step="0.5" defaultValue={steps[i]?.percent ?? ""} className="w-24" aria-label={`Step ${i + 1}: percent off`} /> % off delivery
              </div>
            ))}
          </ActionForm>
        ) : (
          <p className="text-sm">{steps.length ? steps.map((d) => `from ${d.min_amount_etb.toLocaleString("en-US")} ETB: ${d.percent}% off`).join(" · ") : "No discount steps."} <span className="text-muted-foreground">(set by the Super Admin)</span></p>
        )}
      </Panel>
      <Panel title="Delivery cities & fees">
        <p className="mb-2 text-sm text-muted-foreground">Customers can choose the active cities. Each pick-up shop belongs to a city. The city fee is used when distance prices are off or a shop has no saved location (before the bigger-purchase discount); the courier earns it minus Abiye&apos;s commission.</p>
        <ul className="divide-y">
          {on.map((z) => (
            <li key={z.id} className="py-3">
              <ActionForm action={saveDeliveryZone} hidden={{ id: z.id }} submitLabel="Save" size="sm" variant="outline"><ZoneFields z={z} /></ActionForm>
            </li>
          ))}
        </ul>
        {off.length > 0 && (
          <details className="mt-3 rounded-lg border p-3">
            <summary className="cursor-pointer text-sm font-medium">Other Ethiopian cities — switched off ({off.length}): set a fee, tick “Available” and press Save to open one</summary>
            <ul className="mt-2 divide-y">
              {off.map((z) => (
                <li key={z.id} className="py-3">
                  <ActionForm action={saveDeliveryZone} hidden={{ id: z.id }} submitLabel="Save" size="sm" variant="outline"><ZoneFields z={z} /></ActionForm>
                </li>
              ))}
            </ul>
          </details>
        )}
        <div className="mt-4 rounded-lg bg-muted/40 p-3">
          <p className="mb-2 text-sm font-medium">Add a city</p>
          <ActionForm action={saveDeliveryZone} hidden={{ id: "" }} submitLabel="Add city" size="sm" resetOnSuccess><ZoneFields /></ActionForm>
        </div>
      </Panel>
    </div>
  );
}

