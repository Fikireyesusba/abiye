import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { Field, PageHeader, Panel, fieldClass } from "@/components/admin/ui";
import { setDefaultCommission, setMarketplaceOptions } from "@/lib/admin/partner-admin-actions";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Marketplace" };

/** Shops & marketplace → Marketplace: the default commission, selling on / off and the extra-stop delivery share. */
export default async function MarketplacePage() {
  await requirePermission("partners.manage");
  const { data: market } = await (await createSupabaseServerClient()).from("website_settings").select("value").eq("key", "marketplace").maybeSingle();
  const mv = (market?.value ?? {}) as { commission_pct?: number; selling?: boolean; extra_stop_pct?: number };
  const defaultPct = Number(mv.commission_pct ?? 0);
  return (
    <>
      <PageHeader title="Marketplace" description="How shops sell on Abiye: the default commission (a shop can have its own, on its page under Users → Shops), whether shop products are on sale, and the extra-stop delivery share." />
      <Panel title="Commission and selling" className="max-w-xl">
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">Shops marked <span className="font-medium text-foreground">Sells on Abiye</span> (Users → Shops → the shop → Marketplace) add their own products in the Business app. Every new product, change and photo waits for staff under <Link href="/admin/product-approvals" className="text-primary underline">Product approvals</Link>.</p>
            <ActionForm action={setDefaultCommission} submitLabel="Save default commission" className="space-y-2">
              <Field label="Default commission %" htmlFor="default-commission" hint="Abiye's share of each sale for shops without their own commission.">
                <input id="default-commission" name="commission_pct" type="number" min={0} max={100} step="0.01" required defaultValue={defaultPct} className={fieldClass} />
              </Field>
            </ActionForm>
            <ActionForm action={setMarketplaceOptions} submitLabel="Save marketplace settings" className="space-y-2 border-t pt-3">
              <label className="flex items-center gap-2">
                <input type="checkbox" name="selling" defaultChecked={mv.selling === true} className="size-4" />
                <span>Shop products are on sale in the store</span>
              </label>
              <Field label="Each extra shop stop, % of the delivery price" htmlFor="extra-stop" hint="A cart with items from 2 places (our office + 1 shop, or 2 shops) pays the delivery price + this % once; 3 places twice, and so on. The courier earns it too.">
                <input id="extra-stop" name="extra_stop_pct" type="number" min={0} max={100} step="0.01" required defaultValue={Number(mv.extra_stop_pct ?? 100)} className={fieldClass} />
              </Field>
            </ActionForm>
          </div>
        </Panel>
    </>
  );
}
