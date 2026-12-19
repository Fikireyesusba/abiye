import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { DatabaseUpdateNeeded, Field, PageHeader, Panel, SubTabs, Table, Td, fieldClass, isMissingDbFunction, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { addAppUser } from "@/lib/admin/app-user-actions";
import { inviteCustomer } from "@/lib/admin/customer-actions";
import { isPhoneLogin, loginLabel } from "@/lib/account/phone-login";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/guards";
import { first } from "@/lib/catalog/search";
import { formatDateTime } from "@/lib/datetime";
import { surfaceUrl } from "@/lib/security/hosts";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatEthiopianPhone } from "@/lib/validation/phone";

const PAGE = 100;
export type AppUserKind = "customer" | "courier" | "shop";
const PATH: Record<AppUserKind, string> = { customer: "/admin/app-users/customers", courier: "/admin/app-users/couriers", shop: "/admin/app-users/shop-users" };
const TITLE: Record<AppUserKind, string> = { customer: "Customers", courier: "Couriers", shop: "Shop users" };
const DESCRIPTION: Record<AppUserKind, string> = {
  customer: "Everyone with a customer account. Open someone to see their orders, wallet, offers and documents, and to manage their account.",
  courier: "Couriers who sign in to the courier app. Open one to see their deliveries, earnings and payments, vehicle, HR details and documents.",
  shop: "Shop owners and agents who sign in to the Abiye Business app. Open one to link them to their shop and see their HR details and documents.",
};
type SP = Record<string, string | string[] | undefined>;

/**
 * Users → Customers / Couriers / Shop users (app_users.manage): one account type per page, with its account status,
 * and "Add new". Open someone for everything about them (what their app shows, payments, documents, HR, manage).
 */
export async function AppUserList({ kind, sp }: { kind: AppUserKind; sp: SP }) {
  const ctx = await requirePermission("app_users.manage", "customers.view");
  // Customer viewers without App users access keep the read-only customer list.
  if (!ctx.permissions.has("app_users.manage")) redirect(`/admin/customers${typeof sp.q === "string" && sp.q ? `?q=${encodeURIComponent(sp.q)}` : ""}`);
  const supabase = await createSupabaseServerClient();
  const { data: counts, error: countError } = await supabase.rpc("admin_app_user_counts");
  if (isMissingDbFunction(countError)) return <DatabaseUpdateNeeded title={TITLE[kind]} migration="20261209000098_app_users.sql" />;
  const c = (counts ?? {}) as { customer?: number; courier?: number; shop?: number; shop_unlinked?: number };
  const base = PATH[kind];
  const STATUS = [
    { key: "all", label: "All", count: c[kind] ?? 0, ...(kind === "shop" && c.shop_unlinked ? { alert: true } : {}) },
    { key: "active", label: "Active" },
    { key: "deactivated", label: "Deactivated" },
    { key: "add", label: "Add new" },
  ];
  const tab = pickTab(STATUS, sp.tab);
  const q = (first(sp.q) ?? "").trim().slice(0, 60);
  const page = Math.max(0, Number(first(sp.page) ?? 0) || 0);
  const listing = tab !== "add";
  const { data: fetched } = listing
    ? await supabase.rpc("admin_app_users", { p_kind: kind, p_search: q || undefined, p_limit: tab === "all" ? PAGE : 500, p_offset: tab === "all" ? page * PAGE : 0 })
    : { data: null };
  // Account status filter (the list is short enough to filter here; "All" pages through everyone).
  const rows = (fetched ?? []).filter((r) => tab === "all" || (tab === "active" ? r.is_active : !r.is_active));
  const total = tab === "all" ? Number(fetched?.[0]?.total ?? 0) : rows.length;
  const link = (p: number) => `${base}?tab=${tab}${q ? `&q=${encodeURIComponent(q)}` : ""}&page=${p}`;

  return (
    <>
      <PageHeader title={TITLE[kind]} description={`${DESCRIPTION[kind]} Every change is recorded in the activity log under your name.`} />
      {first(sp.deleted) && <p role="status" className="mb-4 rounded-md bg-success/10 p-3 text-sm text-success">The account was deleted. The deletion is recorded in the activity log.</p>}
      <SubTabs base={base} tabs={STATUS} active={tab} keep={{ q: q || undefined }} />

      {listing && (
        <>
          <form method="get" className="mb-4 flex flex-wrap gap-2">
            <input type="hidden" name="tab" value={tab} />
            <input name="q" defaultValue={q} placeholder="Name, User ID, email or phone" maxLength={60} className={`${fieldClass} max-w-xs`} aria-label={`Search ${TITLE[kind].toLowerCase()}`} data-testid="app-user-search" />
            <Button type="submit" variant="outline">Search</Button>
            {q && <Link href={`${base}?tab=${tab}`} className="self-center text-sm text-muted-foreground underline">Clear</Link>}
          </form>
          {kind === "shop" && (c.shop_unlinked ?? 0) > 0 && (
            <p role="status" className="mb-3 rounded-md bg-warning/10 p-3 text-sm">{c.shop_unlinked} shop user(s) are not linked to a shop yet — open them and choose their shop (they cannot use the Business app until then).</p>
          )}
          <Table scroll head={["User ID", "Name", "Sign-in", "Phone", kind === "customer" ? "Orders" : kind === "courier" ? "Duty" : "Shop", "Status", "Last sign-in"]} empty="Nobody found." search={false}>
            {rows.map((r) => (
              <tr key={r.id} data-testid="app-user-row" className="hover:bg-muted/40">
                <Td><Link href={`/admin/app-users/${r.id}`} className="font-mono font-medium text-primary hover:underline" data-testid="app-user-link">{r.member_id ?? "—"}</Link></Td>
                <Td><Link href={`/admin/app-users/${r.id}`} className="hover:underline">{r.full_name || "—"}</Link></Td>
                <Td className="max-w-[14rem] break-all text-xs">{isPhoneLogin(r.email) ? loginLabel(r.email) : r.email}</Td>
                <Td className="text-xs">{r.phone ? formatEthiopianPhone(r.phone) : "—"}</Td>
                <Td className="text-xs">{r.info === "No shop" ? <span className="text-destructive">No shop</span> : r.info}</Td>
                <Td>{r.is_active ? <Badge variant="success">Active</Badge> : <Badge variant="destructive">Deactivated</Badge>}</Td>
                <Td className="text-xs text-muted-foreground">{r.last_sign_in_at ? formatDateTime(r.last_sign_in_at, "en") : "never"}</Td>
              </tr>
            ))}
          </Table>
          {tab === "all" && total > PAGE && (
            <nav className="mt-3 flex items-center gap-3 text-sm" aria-label="Pages">
              {page > 0 && <Link href={link(page - 1)} className="text-primary underline">← Newer</Link>}
              <span className="text-muted-foreground">{page * PAGE + 1}–{Math.min(total, (page + 1) * PAGE)} of {total}</span>
              {(page + 1) * PAGE < total && <Link href={link(page + 1)} className="text-primary underline">Older →</Link>}
            </nav>
          )}
        </>
      )}

      {tab === "add" && kind !== "customer" && (
        <Panel title={kind === "courier" ? "Add a courier" : "Add a shop user"} className="max-w-xl">
          <ActionForm action={addAppUser} hidden={{ kind }} submitLabel="Create account" keepSuccess resetOnSuccess className="space-y-3">
            <Field label="Full name"><input name="fullName" required maxLength={120} className={fieldClass} /></Field>
            <Field label="Email (Gmail)"><input name="email" type="email" required maxLength={254} autoComplete="off" className={fieldClass} /></Field>
            <p className="text-xs text-muted-foreground">
              You see a temporary password once — tell it to them by phone. {kind === "courier" ? <>Couriers sign in at {surfaceUrl("courier") ?? "the courier app"}</> : <>Shop users sign in at {surfaceUrl("business") ?? "the Business app"}</>} and set up two-step login at the first sign-in.{kind === "shop" ? " Then open them and link them to their shop." : ""}
            </p>
          </ActionForm>
        </Panel>
      )}
      {tab === "add" && kind === "customer" && (
        <Panel title="Invite a customer" className="max-w-xl">
          <ActionForm action={inviteCustomer} submitLabel="Send invitation" resetOnSuccess className="space-y-3">
            <Field label="Email" htmlFor="invite-email"><input id="invite-email" name="email" type="email" required maxLength={254} autoComplete="off" className={fieldClass} /></Field>
            <Field label="Name (optional)" htmlFor="invite-name"><input id="invite-name" name="fullName" maxLength={120} autoComplete="off" className={fieldClass} /></Field>
            <p className="text-xs text-muted-foreground">They receive an email with a link to set their password. Then they can sign in and order.</p>
          </ActionForm>
        </Panel>
      )}
    </>
  );
}
