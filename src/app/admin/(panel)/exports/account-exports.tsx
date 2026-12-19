import { Download } from "lucide-react";
import { Panel, fieldClass } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { memberIds } from "@/lib/admin/member-ids";
import type { AdminContext, Permission } from "@/lib/auth/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Who may download "everything" for each kind of account — the same checks as public.admin_account_export. */
export const ACCOUNT_TYPE_PERMS: Record<"customer" | "courier" | "staff" | "shop_user" | "shop", Permission[]> = {
  customer: ["customers.view"],
  courier: ["app_users.manage", "couriers.manage", "partners.manage"],
  staff: ["staff.manage", "hr.manage"],
  shop_user: ["app_users.manage", "couriers.manage", "partners.manage"],
  shop: ["partners.manage"],
};
type Choice = { value: string; label: string };

function PersonForm({ type, choices, placeholder }: { type: string; choices: Choice[] | null; placeholder?: string }) {
  return (
    <form method="get" action="/admin/exports/account" className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="type" value={type} />
      {choices ? (
        <label className="text-xs">Choose
          <select name="member" required defaultValue="" className={`${fieldClass} mt-1 block h-9 max-w-64`} data-testid={`export-${type}-select`}>
            <option value="" disabled>Choose…</option>
            {choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </label>
      ) : (
        <label className="text-xs">{placeholder ?? "User ID"}
          <input name="member" required maxLength={80} placeholder={placeholder ? "e.g. 553326 or 0911…" : "e.g. 553326"} className={`${fieldClass} mt-1 block h-9 w-48`} data-testid={`export-${type}-member`} />
        </label>
      )}
      <Button type="submit" size="sm" data-testid={`export-${type}`}><Download /> Excel</Button>
    </form>
  );
}

const byName = (a: Choice, b: Choice) => a.label.localeCompare(b.label);

/** Reports → Excel exports: "everything" for one customer, courier, staff member, shop user or shop (a box for each). */
export async function AccountExports({ ctx, shops }: { ctx: AdminContext; shops: { id: string; name: string }[] }) {
  const can = (t: keyof typeof ACCOUNT_TYPE_PERMS) => ACCOUNT_TYPE_PERMS[t].some((p) => ctx.permissions.has(p));
  const has = (p: Permission) => ctx.permissions.has(p);
  const supabase = await createSupabaseServerClient();

  const [couriers, shopUsers, staff] = await Promise.all([
    (async (): Promise<Choice[] | null> => {
      if (!can("courier")) return null;
      if (has("couriers.manage")) {
        const { data } = await supabase.rpc("admin_couriers");
        return (data ?? []).filter((c) => c.member_id).map((c) => ({ value: c.member_id, label: `${c.full_name} · ${c.member_id}` })).sort(byName);
      }
      if (has("app_users.manage")) {
        const { data } = await supabase.rpc("admin_app_users", { p_kind: "courier", p_limit: 2000 });
        return (data ?? []).filter((c) => c.member_id).map((c) => ({ value: c.member_id, label: `${c.full_name} · ${c.member_id}` })).sort(byName);
      }
      return null;
    })(),
    (async (): Promise<Choice[] | null> => {
      if (!can("shop_user") || !has("app_users.manage")) return null;
      const { data } = await supabase.rpc("admin_app_users", { p_kind: "shop", p_limit: 2000 });
      return (data ?? []).filter((c) => c.member_id).map((c) => ({ value: c.member_id, label: `${c.full_name}${c.info ? ` (${c.info})` : ""} · ${c.member_id}` })).sort(byName);
    })(),
    (async (): Promise<Choice[] | null> => {
      if (!can("staff")) return null;
      const { data } = await supabase.from("profiles").select("id, full_name, removed_at, role:admin_roles(key, name)").limit(1000);
      const rows = (data ?? []).filter((p) => !["courier", "partner"].includes((p.role as { key?: string } | null)?.key ?? ""));
      const ids = await memberIds(rows.map((p) => p.id));
      return rows.filter((p) => ids.get(p.id)).map((p) => ({
        value: ids.get(p.id)!,
        label: `${p.full_name}${p.removed_at ? " (removed)" : ""} · ${(p.role as { name?: string } | null)?.name ?? ""} · ${ids.get(p.id)}`,
      })).sort(byName);
    })(),
  ]);

  const boxes = [
    can("customer") && (
      <Panel key="customer" title="Customer — everything">
        <p className="mb-3 text-sm text-muted-foreground">Profile, orders and items, payments, refunds, wallet and top-ups, discounts, order feedback, reviews, support tickets, documents, sign-ins, devices and activity.</p>
        <PersonForm type="customer" choices={null} placeholder={has("app_users.manage") ? "User ID, phone or email" : undefined} />
      </Panel>
    ),
    can("courier") && (
      <Panel key="courier" title="Courier — everything">
        <p className="mb-3 text-sm text-muted-foreground">Profile, deliveries and earnings, payments received, vehicle, HR, documents, sign-ins, devices and activity (and anything they ordered).</p>
        <PersonForm type="courier" choices={couriers} />
      </Panel>
    ),
    can("staff") && (
      <Panel key="staff" title="Staff — everything">
        <p className="mb-3 text-sm text-muted-foreground">Profile and role, HR details, documents, personal permissions, sign-ins, devices and everything they did (activity).</p>
        <PersonForm type="staff" choices={staff} />
      </Panel>
    ),
    can("shop_user") && (
      <Panel key="shop_user" title="Shop user — everything">
        <p className="mb-3 text-sm text-muted-foreground">A shop owner or agent: profile, their shop, HR, documents, sign-ins, devices and activity.</p>
        <PersonForm type="shop_user" choices={shopUsers} />
      </Panel>
    ),
    can("shop") && shops.length > 0 && (
      <Panel key="shop" title="Shop — everything">
        <p className="mb-3 text-sm text-muted-foreground">Details and licence, team, products, orders, earnings, payments, promotions, customer feedback, documents and activity.</p>
        <form method="get" action="/admin/exports/account" className="flex flex-wrap items-end gap-2">
          <label className="text-xs">Shop
            <select name="shop" required defaultValue="" className={`${fieldClass} mt-1 block h-9 max-w-64`} data-testid="export-shop-select">
              <option value="" disabled>Choose a shop</option>
              {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <Button type="submit" size="sm" data-testid="export-shop"><Download /> Excel</Button>
        </form>
      </Panel>
    ),
  ].filter(Boolean);
  if (!boxes.length) return null;
  return (
    <section data-testid="exports-account">
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Everything about one customer, courier, staff member or shop</h2>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{boxes}</div>
    </section>
  );
}
