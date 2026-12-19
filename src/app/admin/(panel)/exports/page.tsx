import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, Panel, fieldClass } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { clearTickets } from "@/lib/admin/support-actions";
import type { Permission } from "@/lib/auth/permissions";
import { EXPORT_GROUPS, FEATURE_EXPORTS, type ExportGroup } from "@/lib/admin/feature-exports";
import { requirePermission } from "@/lib/auth/guards";
import { ACCOUNT_EXPORT_PERMS, EXPORTS_ANY_OF } from "@/lib/auth/permissions";
import { zoneToday } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Excel exports" };

type Item = { title: string; group: ExportGroup; text: string; href: string; perms: Permission[]; dated?: boolean; extra?: Record<string, string>; clear?: string; form?: "sales" | "shop" | "courier" };
const ITEMS: Item[] = [
  { title: "Orders", group: "Sales & orders", text: "Every order with items, customer, delivery, payment and status.", href: "/admin/orders/export", perms: ["orders.view_all"], dated: true, extra: { status: "all" } },
  { title: "Payments", group: "Finance", text: "Bank payments and wallet top-ups with reference, bank account and decision.", href: "/admin/payments/export", perms: ["payments.view"], dated: true, extra: { status: "all", topups: "1" } },
  { title: "Customers", group: "Users", text: "Every customer account: User ID, name, email, phone, sex, date of birth, orders, balance, sign-in.", href: "/admin/exports/download", perms: ["customers.view"], extra: { kind: "customers" } },
  { title: "Products & stock", group: "Products", text: "All products with prices, stock levels, low-stock level, status and ratings.", href: "/admin/exports/download", perms: ["products.view"], extra: { kind: "products" } },
  { title: "Wallet", group: "Finance", text: "Current customer balances and the top-ups of the chosen dates.", href: "/admin/exports/download", perms: ["wallet.manage"], dated: true, extra: { kind: "wallet" } },
  { title: "Support tickets", group: "Support", text: "Tickets with topic, details, status, staff, messages and the customer's rating.", href: "/admin/exports/download", perms: ["support.view"], dated: true, extra: { kind: "support" }, clear: "tickets" },
  { title: "Staff performance", group: "Staff tools", text: "KPIs per staff member with their targets and % reached.", href: "/admin/exports/download", perms: ["kpi.view"], dated: true, extra: { kind: "kpi" } },
  { title: "Courier orders", group: "Delivery", text: "Orders handled by couriers: courier (User ID), city, times, delivery fee, courier earned and paid out.", href: "/admin/exports/download", perms: ["couriers.manage"], dated: true, extra: { kind: "courier_orders" }, form: "courier" },
  { title: "Payouts (shops & couriers)", group: "Finance", text: "Payments made to shops and couriers: date, name, period, amount, reference, bank account used, by whom — and the orders, refunds and deductions each payment settled.", href: "/admin/exports/download", perms: ["finance.payouts"], dated: true, extra: { kind: "finance_payouts" } },
  { title: "Partner shop orders", group: "Shops & marketplace", text: "Orders collected at partner shops: shop, city, status, courier (User ID), paid / picked up / at the shop / collected times, delivery fee, order total, shop earned and when it was paid out.", href: "/admin/exports/download", perms: ["partners.manage"], dated: true, extra: { kind: "partner_orders" }, form: "shop" },
  { title: "Sales report", group: "Reports", text: "The daily closing or monthly statement of Sales reports (the figures for your accountant).", href: "/admin/reports/export", perms: ["analytics.view"], form: "sales" },
  { title: "Refunds", group: "Finance", text: "Money back to customers: date, order, User ID, order total, amount, how (bank / cash / balance), reason, reference, by whom.", href: "/admin/exports/download", perms: ["refunds.manage"], dated: true, extra: { kind: "refunds" } },
  { title: "Promotion uses", group: "Products", text: "Every order paid with a promo code: User ID, order, items, original price, discount and price paid.", href: "/admin/exports/download", perms: ["promotions.manage"], dated: true, extra: { kind: "promotions" } },
  { title: "Activity log", group: "Security", text: "Who did what and when (with User IDs).", href: "/admin/activity/export", perms: ["audit.view"], dated: true, extra: { type: "" }, clear: "/admin/activity" },
  { title: "Notifications", group: "System", text: "Every message sent (Telegram, email, phone).", href: "/admin/notifications/export", perms: ["settings.manage"], dated: true, clear: "/admin/notifications?tab=messages" },
  { title: "Signed-in users", group: "Security", text: "Who is signed in, last sign-in of every account, app installs.", href: "/admin/users/export", perms: ["security.manage"], extra: { tab: "last" } },
  { title: "Everything", group: "System", text: "One file with a sheet for every area (before a reset).", href: "/admin/data/export", perms: ["data.manage"] },
  // One export per feature (owner document 19.12, part 4) — public.admin_feature_export.
  ...FEATURE_EXPORTS.map((f) => ({ title: f.title, group: f.group, text: f.text, href: "/admin/exports/feature", perms: f.perms, dated: f.dated, extra: { kind: f.kind } })),
];

/** Every Excel export in one place. Each export is recorded and a copy goes to the receipts Telegram group. */
export default async function ExportsPage() {
  const ctx = await requirePermission(...EXPORTS_ANY_OF);
  if (ctx.role !== "super_admin") notFound(); // Excel downloads: Super Admin only
  const today = zoneToday();
  const monthStart = `${today.slice(0, 7)}-01`;
  const items = ITEMS.filter((i) => i.perms.some((p) => ctx.permissions.has(p)));
  const canAccount = ACCOUNT_EXPORT_PERMS.some((p) => ctx.permissions.has(p));
  const shops = ctx.permissions.has("partners.manage")
    ? ((await (await createSupabaseServerClient()).from("partner_shops").select("id, name").eq("is_house", false).order("name")).data ?? [])
    : [];
  const couriers = ctx.permissions.has("couriers.manage")
    ? ((await (await createSupabaseServerClient()).rpc("admin_couriers")).data ?? [])
    : [];
  return (
    <>
      <PageHeader title="Excel exports" description="Download your data as Excel (.xlsx) — Super Admin only. Every export is recorded in the activity log and a copy of the file is sent to the receipts Telegram group. Data can only be cleared after it was exported." />
      <div className="space-y-6" data-testid="exports">
        {canAccount && (
          <section data-testid="exports-account">
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">One account or one shop — everything</h2>
            <div className="grid gap-4 md:grid-cols-2">
              <Panel title="One account — everything">
                <p className="mb-3 text-sm text-muted-foreground">Everything about one customer, courier, shop user or staff member in one file, a sheet each: profile, orders, payments, refunds, wallet, discounts, feedback, reviews, tickets, deliveries and earnings, shop, HR, documents, permissions, sign-ins, devices and activity (what you are allowed to see).</p>
                <form method="get" action="/admin/exports/account" className="flex flex-wrap items-end gap-2">
                  <label className="text-xs">User ID<input name="member" required inputMode="numeric" pattern="[A-Za-z0-9-]{3,20}" placeholder="e.g. 553326" className={`${fieldClass} mt-1 block h-9 w-36`} data-testid="export-account-member" /></label>
                  <Button type="submit" size="sm" data-testid="export-account"><Download /> Excel</Button>
                </form>
              </Panel>
              {shops.length > 0 && (
                <Panel title="One shop — everything">
                  <p className="mb-3 text-sm text-muted-foreground">Everything about one shop in one file: details, team, products, orders, earnings, payments, promotions, customer feedback, documents and activity.</p>
                  <form method="get" action="/admin/exports/account" className="flex flex-wrap items-end gap-2">
                    <label className="text-xs">Shop
                      <select name="shop" required defaultValue="" className={`${fieldClass} mt-1 block h-9`} data-testid="export-shop-select">
                        <option value="" disabled>Choose a shop</option>
                        {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    </label>
                    <Button type="submit" size="sm" data-testid="export-shop"><Download /> Excel</Button>
                  </form>
                </Panel>
              )}
            </div>
          </section>
        )}
        {EXPORT_GROUPS.map((g) => {
          const list = items.filter((i) => i.group === g);
          if (!list.length) return null;
          return (
          <section key={g} data-testid={`exports-group-${g}`}>
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{g}</h2>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {list.map((i) => (
          <Panel key={i.title} title={i.title}>
            <p className="mb-3 text-sm text-muted-foreground">{i.text}</p>
            {i.form === "sales" ? (
              <div className="space-y-2">
                <form method="get" action={i.href} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="kind" value="day" />
                  <label className="text-xs">Day<input type="date" name="value" required defaultValue={today} max={today} className={`${fieldClass} mt-1 block h-9`} /></label>
                  <Button type="submit" size="sm" data-testid="export-Sales report-day"><Download /> Daily closing</Button>
                </form>
                <form method="get" action={i.href} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="kind" value="month" />
                  <label className="text-xs">Month<input type="month" name="value" required defaultValue={today.slice(0, 7)} max={today.slice(0, 7)} className={`${fieldClass} mt-1 block h-9`} /></label>
                  <Button type="submit" size="sm" data-testid="export-Sales report"><Download /> Monthly statement</Button>
                </form>
              </div>
            ) : (
            <form method="get" action={i.href} className="flex flex-wrap items-end gap-2">
              {Object.entries(i.extra ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
              {i.form === "courier" && (
                <label className="text-xs">Courier
                  <select name="courier" defaultValue="" className={`${fieldClass} mt-1 block h-9`}>
                    <option value="">All couriers</option>
                    {couriers.map((c) => <option key={c.id} value={c.id}>{c.full_name} · {c.member_id}</option>)}
                  </select>
                </label>
              )}
              {i.form === "shop" && (
                <label className="text-xs">Shop
                  <select name="shop" defaultValue="" className={`${fieldClass} mt-1 block h-9`}>
                    <option value="">All shops</option>
                    {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
              )}
              {i.dated && (
                <>
                  <label className="text-xs">From<input type="date" name="from" required defaultValue={monthStart} max={today} className={`${fieldClass} mt-1 block h-9`} /></label>
                  <label className="text-xs">To<input type="date" name="to" required defaultValue={today} max={today} className={`${fieldClass} mt-1 block h-9`} /></label>
                </>
              )}
              <Button type="submit" size="sm" data-testid={`export-${i.title}`}><Download /> Excel</Button>
            </form>
            )}
            {i.clear === "tickets" && ctx.permissions.has("support.manage") && (
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer text-destructive">Clear closed tickets</summary>
                <p className="my-2 text-xs text-muted-foreground">Deletes resolved / closed tickets opened in these dates. First download the Support tickets export for the same (or wider) dates; clearing is allowed for 30 minutes after it.</p>
                <ActionForm action={clearTickets} submitLabel="Clear closed tickets" variant="destructive" size="sm" confirm="Permanently delete the closed tickets of these dates?" className="flex flex-wrap items-end gap-2 space-y-0">
                  <label className="text-xs">From<input type="date" name="from" required max={today} className={`${fieldClass} mt-1 block h-9`} /></label>
                  <label className="text-xs">To<input type="date" name="to" required max={today} className={`${fieldClass} mt-1 block h-9`} /></label>
                </ActionForm>
              </details>
            )}
            {i.clear?.startsWith("/") && <p className="mt-3 text-xs"><Link href={i.clear} className="text-primary hover:underline">Clear entries (after exporting) →</Link></p>}
          </Panel>
        ))}
            </div>
          </section>
          );
        })}
      </div>
    </>
  );
}
