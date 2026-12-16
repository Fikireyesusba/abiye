import { ActionForm } from "@/components/admin/action-form";
import { Field, Panel } from "@/components/admin/ui";
import { Input } from "@/components/ui/input";
import { saveDeliveryDiscounts, saveDeliveryZone, saveSettings } from "@/lib/admin/settings-actions";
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
  const { data: zones } = await supabase.from("delivery_zones").select("*").order("sort_order");
  const steps = s.delivery.delivery_discounts ?? [];
  const on = (zones ?? []).filter((z) => z.is_active);
  const off = (zones ?? []).filter((z) => !z.is_active);
  return (
    <div className="space-y-6">
      <Panel title="Fulfillment & payment window">
        <ActionForm action={saveSettings} hidden={{ key: "delivery" }} submitLabel="Save">
          <div className="flex flex-wrap gap-6 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" name="delivery_enabled" defaultChecked={s.delivery.delivery_enabled} className="size-4 accent-[var(--primary)]" /> Home delivery available</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="pickup_enabled" defaultChecked={s.delivery.pickup_enabled} className="size-4 accent-[var(--primary)]" /> Shop pickup available</label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Free delivery from (ETB)" hint="Empty = never free"><Input name="free_delivery_threshold_etb" type="number" min={0} step="0.01" defaultValue={s.delivery.free_delivery_threshold_etb ?? ""} /></Field>
            <Field label="Payment window (minutes)" hint="Unpaid orders are released after this and their stock is free for the next buyer (first to pay gets it)"><Input name="payment_window_minutes" type="number" min={5} max={10080} required defaultValue={s.delivery.payment_window_minutes ?? 30} /></Field>
          </div>
        </ActionForm>
      </Panel>
      <Panel title="Delivery discount for bigger purchases">
        <p className="mb-3 text-sm text-muted-foreground">The bigger the purchase (products and printing, before any promo code), the lower the delivery fee the customer pays — e.g. from 5,000 ETB 10 % off, from 10,000 ETB 30 % off (a 1,000 ETB delivery becomes 900, then 700). The courier still earns the city&apos;s full delivery price.</p>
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
        <p className="mb-2 text-sm text-muted-foreground">Customers can choose the active cities. The fee is the city&apos;s full delivery price (before the bigger-purchase discount) — it is also what the courier earns.</p>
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

