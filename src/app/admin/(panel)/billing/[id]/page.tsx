import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, Panel, fieldClass } from "@/components/admin/ui";
import { LicencePeople, Statements, day, etb, monthName, type LicencePerson, type Statement } from "@/components/billing/billing-view";
import { billShopMonth, setLicencePrice } from "@/lib/admin/billing-actions";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Shop billing" };
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type ShopBilling = { price_etb: number | null; price_updated_at: string | null; people: LicencePerson[]; months: Statement[] };

export default async function ShopBillingPage({ params }: PageProps<"/admin/billing/[id]">) {
  await requirePermission("billing.manage");
  const { id } = await params;
  if (!GUID.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const [{ data, error }, { data: shop }] = await Promise.all([
    supabase.rpc("admin_shop_billing", { p_shop: id }),
    supabase.from("partner_shops").select("name").eq("id", id).maybeSingle(),
  ]);
  if (error || !data) notFound();
  const b = data as unknown as ShopBilling;
  const unbilled = b.months.slice(1).filter((m) => !m.licence_billed && Number(m.licence_etb) > 0);
  const price = b.price_etb === null ? null : Number(b.price_etb);
  return (
    <>
      <Link href="/admin/billing" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Billing</Link>
      <PageHeader title={`${shop?.name ?? "Shop"} · Billing`} description="1 free user (the owner); every other active user is an extra licence at this shop's monthly price, charged by the day and taken from the next payment." />
      <div className="grid gap-4 lg:grid-cols-[1fr_2fr]">
        <div className="space-y-4">
          <Panel title="Licence price">
            <div data-testid="licence-price">
            <ActionForm action={setLicencePrice} hidden={{ shopId: id }} submitLabel="Save price" locked={false} className="space-y-2">
              <label className="block text-sm">ETB per extra user per month
                <input name="price" type="number" min={0} max={100000} step="0.01" defaultValue={price ?? ""} placeholder="not set" className={`${fieldClass} mt-1`} aria-label="Licence price" />
              </label>
              <p className="text-xs text-muted-foreground">{price === null ? "Not set: extra users are not charged until you set it." : `Now ${etb(price)}${b.price_updated_at ? ` (since ${day(b.price_updated_at.slice(0, 10))})` : ""}.`} A new price counts for months not billed yet.</p>
            </ActionForm>
            </div>
          </Panel>
          <Panel title="Users and licences">
            <LicencePeople people={b.people} price={price} />
          </Panel>
          {unbilled.length > 0 && (
            <Panel title="Bill now">
              <p className="mb-2 text-xs text-muted-foreground">The daily job bills last month on the 1st. Use this if it has not run yet.</p>
              {unbilled.map((m) => (
                <ActionForm key={m.month} action={billShopMonth} hidden={{ shopId: id, month: m.month }} submitLabel={`Bill ${monthName(m.month)} (${etb(m.licence_etb)})`} locked={false} size="sm" className="mb-2" />
              ))}
            </Panel>
          )}
        </div>
        <Panel title="Monthly statements">
          <Statements months={b.months} />
        </Panel>
      </div>
    </>
  );
}
