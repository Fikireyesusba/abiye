import type { Metadata } from "next";
import Link from "next/link";
import { IdentityCard } from "./identity-card";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import type { HrDetails } from "@/components/admin/hr-form";
import { PayeeCard, type FinanceOverview } from "@/components/admin/payee-card";
import { PersonHr } from "@/components/admin/person-hr";
import { DatabaseUpdateNeeded, Field, Frame, PageHeader, Panel, SubTabs, Table, Td, fieldClass, isMissingDbFunction, pickTab } from "@/components/admin/ui";
import { StatusBadge } from "@/components/status/status-badge";
import { Badge } from "@/components/ui/badge";
import { PhoneInput } from "@/components/ui/phone-input";
import { isPhoneLogin, loginLabel } from "@/lib/account/phone-login";
import { actionLabel } from "@/lib/admin/activity";
import { appUserAdjustEarning, appUserDelete, appUserMarkRead, appUserRemoveDevice, appUserResetTwoStep, appUserSetActive, appUserSetCities, appUserTempPassword } from "@/lib/admin/app-user-actions";
import { giveVehicle, saveCourier } from "@/lib/admin/courier-admin-actions";
import { deleteCustomer, resendCustomerInvite, sendCustomerPasswordReset, setCustomerActive, setTemporaryPassword, updateCustomerDetails } from "@/lib/admin/customer-actions";
import { setPersonDuty } from "@/lib/admin/duty-actions";
import { setPartnerStaff } from "@/lib/admin/partner-admin-actions";
import { signOutUser } from "@/lib/admin/session-actions";
import { updateStaffDetails } from "@/lib/admin/staff-actions";
import { adjustWallet } from "@/lib/admin/wallet-actions";
import { ageFrom, maxBirthDate } from "@/lib/age";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { formatETB, toSantim } from "@/lib/money";
import { isGuid } from "@/lib/orders/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatEthiopianPhone } from "@/lib/validation/phone";

export const metadata: Metadata = { title: "App user" };
const etb = (n: number | string | null | undefined) => formatETB(toSantim(Number(n ?? 0)));
const when = (d: string | null | undefined) => (d ? formatDateTime(d, "en") : "—");
const VEHICLE: Record<string, string> = { on_foot: "On foot", bicycle: "Bicycle", motorcycle: "Motorcycle", car: "Car", three_wheeler: "Three-wheeler" };
const KIND_LABEL = { customer: "Customer", courier: "Courier", shop: "Shop user" } as const;
const BACK = { customer: "customers", courier: "couriers", shop: "shop-users" } as const;

type Row = Record<string, string | number | boolean | null>;
interface AppUser {
  kind: "customer" | "courier" | "shop";
  id: string; email: string; member_id: string | null; created_at: string; email_confirmed_at: string | null; last_sign_in_at: string | null;
  banned_until: string | null; two_step: boolean; sessions: number; last_session_at: string | null;
  devices: { id: string; user_agent: string | null; created_at: string; last_used_at: string | null }[];
  installs: { platform: string; first_seen: string; last_seen: string; opens: number }[];
  tickets: { id: string; ticket_number: string; subject: string; status: string; category: string; created_at: string; last_message_at: string }[];
  account: Row & { full_name: string | null; phone: string | null; date_of_birth: string | null; sex: string | null };
  activity: { at: string; action: string; entity_type: string; metadata: Record<string, unknown> | null; by: string | null }[];
  // customers
  order_count?: number; orders?: Row[]; addresses?: string[]; ledger?: Row[]; topups?: Row[]; promos?: Row[];
  // couriers / shop users
  hr?: HrDetails | null; documents?: Row[];
  courier?: (Row & { available_zone_ids: string[] }) | null; cities?: { id: string; name: string; mine: boolean }[]; vehicles?: Row[];
  deliveries?: Row[]; delivery_count?: number; earnings?: Row[]; unpaid_etb?: number; payouts?: Row[]; notifications?: Row[]; unread?: number;
  shop?: Row | null; shops?: { id: string; name: string; city: string | null }[]; shop_orders?: Row[];
}

/** One app user: what their app shows (read-only mirror) and everything to manage their account. */
export default async function AppUserPage({ params, searchParams }: PageProps<"/admin/app-users/[id]">) {
  const ctx = await requirePermission("app_users.manage");
  const { id } = await params;
  if (!isGuid(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_app_user", { p_user_id: id });
  if (isMissingDbFunction(error)) return <DatabaseUpdateNeeded title="App user" migration="20261209000098_app_users.sql" />;
  if (error || !data) notFound();
  const u = data as unknown as AppUser;
  const a = u.account ?? {};
  const isCustomer = u.kind === "customer";
  const active = isCustomer ? !a.deactivated_at : a.is_active === true;
  const hidden = { userId: u.id };
  const phoneLogin = isPhoneLogin(u.email);
  const choices = u.kind === "courier" && ctx.permissions.has("vehicles.manage")
    ? ((await supabase.rpc("admin_vehicle_choices", { p_courier: u.id })).data ?? []) : [];

  const canIdentity = isCustomer && ctx.permissions.has("customers.view");
  const TABS = [
    { key: "profile", label: "Profile" },
    ...(isCustomer ? [
      { key: "orders", label: "Orders", count: u.order_count ?? 0 },
      { key: "wallet", label: "Wallet" },
      { key: "offers", label: "Offers", count: (u.promos ?? []).length },
      ...(canIdentity ? [{ key: "documents", label: "Documents" }] : []),
    ] : []),
    ...(u.kind === "courier" ? [
      { key: "duty", label: "Duty & cities" },
      { key: "deliveries", label: "Deliveries", count: u.delivery_count ?? 0 },
      { key: "earnings", label: "Earnings & payments" },
      { key: "notifications", label: "Notifications", count: u.unread ?? 0, ...(u.unread ? { alert: true } : {}) },
      { key: "vehicle", label: "Vehicle & documents" },
    ] : []),
    ...(u.kind === "shop" ? [
      { key: "shop", label: "Shop", ...(u.shop ? {} : { count: 1, alert: true }) },
      { key: "shop-orders", label: "Shop orders", count: (u.shop_orders ?? []).length },
      { key: "earnings", label: "Shop earnings" },
    ] : []),
    ...(!isCustomer && ctx.permissions.has("hr.manage") ? [{ key: "hr", label: "Documents & HR" }] : []),
    { key: "support", label: "Support", count: (u.tickets ?? []).length },
    { key: "devices", label: "Sign-in & devices" },
    { key: "activity", label: "Activity", count: (u.activity ?? []).length },
    { key: "manage", label: "Manage account" },
  ];
  const tab = pickTab(TABS, (await searchParams).tab);
  // Earnings & payments (couriers): this courier's line from Users → Payouts due (finance.payouts).
  const finance = tab === "earnings" && u.kind === "courier" && ctx.permissions.has("finance.payouts")
    ? (await supabase.rpc("admin_finance_overview", {})).data as unknown as FinanceOverview | null : null;
  const payee = finance?.couriers.find((x) => x.id === u.id) ?? null;
  // Documents (customers): the optional ID they gave (Manage services → Customer ID).
  const idDoc = tab === "documents" && canIdentity
    ? (await supabase.rpc("admin_customer_identity", { p_user_id: u.id })).data as { id_type: string; id_number: string; id_expiry: string | null; updated_at?: string } | null : null;

  return (
    <>
      <Link href={`/admin/app-users/${BACK[u.kind]}`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden /> {KIND_LABEL[u.kind]}s</Link>
      <PageHeader title={`${a.full_name || "No name"} · User ID ${u.member_id ?? "—"}`} description={`${KIND_LABEL[u.kind]} · ${loginLabel(u.email)} · joined ${when(u.created_at)}`}
        actions={
          <div className="flex flex-wrap gap-2" data-testid="app-user-badges">
            <Badge variant="secondary" data-testid="app-user-kind">{KIND_LABEL[u.kind]}</Badge>
            {active ? <Badge variant="success">Active</Badge> : <Badge variant="destructive">Deactivated</Badge>}
            {u.kind === "courier" && (u.courier?.on_duty ? <Badge variant="success">On duty</Badge> : <Badge variant="outline">Off duty</Badge>)}
            {u.sessions > 0 ? <Badge variant="success">Signed in</Badge> : <Badge variant="outline">Not signed in</Badge>}
          </div>
        } />
      {isCustomer && a.deactivated_at && (
        <p role="status" className="mb-4 rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          Deactivated {when(String(a.deactivated_at))}{a.deactivated_by_name ? ` by ${a.deactivated_by_name}` : ""}. Reason: {a.deactivation_reason || "—"}.
        </p>
      )}
      <p className="mb-3 text-xs text-muted-foreground">You see what their app shows. Changes you make are recorded under your name ({ctx.fullName}).</p>
      <SubTabs base={`/admin/app-users/${u.id}`} tabs={TABS} active={tab} />

      {tab === "profile" && (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <IdentityCard userId={u.id} ctx={ctx} />
          <Panel title="Personal details">
            <dl className="mb-4 grid gap-2 text-sm sm:grid-cols-2" data-testid="app-user-profile">
              <div><dt className="text-muted-foreground">Name</dt><dd className="font-medium">{a.full_name || "—"}</dd></div>
              <div><dt className="text-muted-foreground">Sign-in</dt><dd className="break-all">{phoneLogin ? `Phone account — ${loginLabel(u.email)}` : u.email}</dd></div>
              <div><dt className="text-muted-foreground">Phone</dt><dd>{a.phone ? <a href={`tel:${a.phone}`} className="text-primary">{formatEthiopianPhone(String(a.phone))}</a> : "—"}</dd></div>
              <div><dt className="text-muted-foreground">Date of birth</dt><dd>{a.date_of_birth ? `${a.date_of_birth} (${ageFrom(String(a.date_of_birth))} years)` : "—"}</dd></div>
              <div><dt className="text-muted-foreground">Sex</dt><dd className="capitalize">{a.sex ?? "—"}</dd></div>
              {isCustomer && <div><dt className="text-muted-foreground">Account approval</dt><dd className="capitalize">{String(a.approval_status ?? "—").replaceAll("_", " ")}</dd></div>}
              {isCustomer && <div><dt className="text-muted-foreground">Default address</dt><dd>{a.default_address || "—"}</dd></div>}
              {!isCustomer && <div><dt className="text-muted-foreground">Last active in the app</dt><dd>{when(a.last_active_at as string | null)}</dd></div>}
            </dl>
            <details className="rounded-md border p-3">
              <summary className="cursor-pointer text-sm font-medium">Change personal details</summary>
              {isCustomer ? (
                <ActionForm action={updateCustomerDetails} hidden={hidden} submitLabel="Save details" size="sm" keepSuccess className="mt-3 space-y-3"
                  confirm="Change this customer's personal details? A new email becomes their sign-in.">
                  <label className="block text-sm">Full name<input name="fullName" required minLength={2} maxLength={120} defaultValue={a.full_name ?? ""} className={`${fieldClass} mt-1`} /></label>
                  <label className="block text-sm">Phone<PhoneInput defaultValue={a.phone} className="mt-1" /></label>
                  <label className="block text-sm">Email (sign-in)<input name="email" type="email" required maxLength={254} defaultValue={u.email} className={`${fieldClass} mt-1`} /></label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-sm">Date of birth<input name="dateOfBirth" type="date" min="1900-01-01" max={maxBirthDate(10)} defaultValue={a.date_of_birth ?? ""} className={`${fieldClass} mt-1`} /></label>
                    <label className="block text-sm">Sex
                      <select name="sex" defaultValue={a.sex ?? ""} className={`${fieldClass} mt-1`}><option value="">—</option><option value="female">Female</option><option value="male">Male</option></select>
                    </label>
                  </div>
                </ActionForm>
              ) : (
                <ActionForm action={updateStaffDetails} hidden={hidden} submitLabel="Save details" size="sm" keepSuccess className="mt-3 space-y-3">
                  <label className="block text-sm">Full name<input name="fullName" required maxLength={120} defaultValue={a.full_name ?? ""} className={`${fieldClass} mt-1`} /></label>
                  <label className="block text-sm">Phone<input name="phone" type="tel" maxLength={20} defaultValue={a.phone ? `0${String(a.phone).slice(4)}` : ""} placeholder="0911 234 567" className={`${fieldClass} mt-1`} /></label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-sm">Date of birth<input name="dateOfBirth" type="date" min="1900-01-01" max={maxBirthDate(14)} defaultValue={a.date_of_birth ?? ""} className={`${fieldClass} mt-1`} /></label>
                    <label className="block text-sm">Sex
                      <select name="sex" defaultValue={a.sex ?? ""} className={`${fieldClass} mt-1`}><option value="">—</option><option value="female">Female</option><option value="male">Male</option></select>
                    </label>
                  </div>
                </ActionForm>
              )}
            </details>
          </Panel>
          <div className="space-y-6">
            {isCustomer && (
              <Panel title="Delivery addresses" scroll>
                {(u.addresses ?? []).length ? <ul className="space-y-2 text-sm">{(u.addresses ?? []).map((x) => <li key={x}>{x}</li>)}</ul> : <p className="text-sm text-muted-foreground">None yet.</p>}
              </Panel>
            )}
            {u.kind === "courier" && (
              <Panel title="In the courier app now">
                <p className="text-sm">{u.courier?.on_duty ? `● On duty since ${when(u.courier.on_duty_since as string | null)}` : "○ Off duty"}</p>
                <p className="mt-1 text-sm">Cities: {(u.cities ?? []).filter((c) => c.mine).map((c) => c.name).join(", ") || "none"}</p>
                <p className="mt-1 text-sm">Vehicle: {VEHICLE[String(u.courier?.vehicle ?? "")] ?? "not set"}{u.courier?.plate_number ? ` · ${u.courier.plate_number}` : ""}</p>
                <p className="mt-1 text-sm">To be paid: <span className="font-medium tabular-nums">{etb(u.unpaid_etb)}</span> · {u.unread ?? 0} unread notification(s)</p>
              </Panel>
            )}
            {u.kind === "shop" && (
              <Panel title="In the Business app now">
                <p className="text-sm">{u.shop ? <>Shop: <span className="font-medium">{String(u.shop.name)}</span> · {String(u.shop.city ?? "")}</> : <span className="text-destructive">Not linked to a shop — they cannot use the Business app.</span>}</p>
                <p className="mt-1 text-sm">Shop earnings to be paid: <span className="font-medium tabular-nums">{etb(u.unpaid_etb)}</span></p>
              </Panel>
            )}
            {isCustomer && <Panel title="Wallet"><p className="text-2xl font-semibold tabular-nums">{etb(a.wallet_balance_etb as number)}</p></Panel>}
          </div>
        </div>
      )}

      {tab === "orders" && isCustomer && (
        <Table scroll head={["Order", "Total", "Status", "Payment", "How", "Placed"]} empty="No orders yet.">
          {(u.orders ?? []).map((o) => (
            <tr key={String(o.id)}>
              <Td>{ctx.permissions.has("orders.view_all") ? <Link href={`/admin/orders/${o.id}`} className="font-mono text-primary hover:underline">{String(o.order_number)}</Link> : <span className="font-mono">{String(o.order_number)}</span>}</Td>
              <Td className="tabular-nums">{etb(o.total_etb as number)}</Td>
              <Td><StatusBadge kind="order" status={String(o.status)} /></Td>
              <Td><StatusBadge kind="payment" status={String(o.payment_status)} /></Td>
              <Td className="text-xs">{String(o.fulfillment_method).replaceAll("_", " ")}{o.city ? ` · ${o.city}` : ""}</Td>
              <Td className="text-xs text-muted-foreground">{when(String(o.created_at))}</Td>
            </tr>
          ))}
        </Table>
      )}

      {tab === "wallet" && isCustomer && (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Panel title="Wallet balance">
            <p className="text-2xl font-semibold tabular-nums" data-testid="wallet-balance">{etb(a.wallet_balance_etb as number)}</p>
            <ul className="mt-3 max-h-[45vh] divide-y overflow-y-auto text-xs">
              {(u.ledger ?? []).map((l) => (
                <li key={String(l.id)} className="flex flex-wrap justify-between gap-2 py-1.5">
                  <span>{String(l.kind).replaceAll("_", " ")}{l.note ? ` · ${l.note}` : ""}</span>
                  <span className="tabular-nums">{Number(l.amount_etb) > 0 ? "+" : "−"}{etb(Math.abs(Number(l.amount_etb)))} → {etb(l.balance_after_etb as number)}</span>
                  <span className="w-full text-muted-foreground">{when(String(l.created_at))}</span>
                </li>
              ))}
            </ul>
            {(u.ledger ?? []).length === 0 && <p className="text-sm text-muted-foreground">No wallet movements yet.</p>}
          </Panel>
          <div className="space-y-6">
            <Panel title="Correct the balance">
              <ActionForm action={adjustWallet} hidden={hidden} submitLabel="Correct balance" size="sm" variant="outline" className="space-y-2"
                confirm="Change this customer's balance? This is recorded in the activity log with your name.">
                <label className="block text-sm">Amount (ETB, use − to subtract)<input name="amount" inputMode="decimal" required placeholder="200 or -200" className={`${fieldClass} mt-1`} /></label>
                <label className="block text-sm">Reason<input name="reason" required minLength={3} maxLength={500} className={`${fieldClass} mt-1`} /></label>
              </ActionForm>
            </Panel>
            <Panel title="Top-ups" scroll>
              {(u.topups ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No top-ups.</p> : (
                <ul className="divide-y text-xs">
                  {(u.topups ?? []).map((t) => (
                    <li key={String(t.id)} className="flex flex-wrap justify-between gap-2 py-1.5">
                      <span className="font-mono">{String(t.topup_number ?? "")}</span><span className="tabular-nums">{etb(t.amount_etb as number)}</span>
                      <span className="capitalize">{String(t.status ?? "")}</span><span className="w-full text-muted-foreground">{when(String(t.created_at))}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </div>
      )}

      {tab === "offers" && isCustomer && (
        <Panel title="Offers & personal codes" className="max-w-3xl">
          {(u.promos ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No personal codes. (General offers everyone sees: Promotions.)</p> : (
            <ul className="divide-y text-sm">
              {(u.promos ?? []).map((p) => (
                <li key={`${p.code}-${p.given_at}`} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="font-mono">{String(p.code)}</span><span className="text-xs text-muted-foreground">{String(p.title ?? "")}</span>
                  {p.used_at ? <Badge variant="success">used {when(String(p.used_at))}</Badge> : p.active ? <Badge variant="outline">not used yet</Badge> : <Badge variant="secondary">ended</Badge>}
                </li>
              ))}
            </ul>
          )}
          {ctx.permissions.has("customers.view") && <p className="mt-3 text-xs text-muted-foreground">Give or remove personal codes: <Link href={`/admin/customers/${u.id}?tab=promos`} className="text-primary underline">Customers → Promo codes</Link>.</p>}
        </Panel>
      )}

      {tab === "duty" && u.kind === "courier" && (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Panel title="Duty">
            <p className="mb-3 text-sm">{u.courier?.on_duty ? `On duty since ${when(u.courier.on_duty_since as string | null)}: new deliveries for their cities can go to them.` : "Off duty: no new deliveries go to them."}</p>
            <ActionForm action={setPersonDuty} hidden={{ userId: u.id, on: u.courier?.on_duty ? "false" : "true" }} submitLabel={u.courier?.on_duty ? "Set off duty" : "Set on duty"}
              size="sm" variant={u.courier?.on_duty ? "outline" : "default"} confirm={u.courier?.on_duty ? "Set this courier off duty?" : "Set this courier on duty?"} />
          </Panel>
          <Panel title="Cities they deliver to">
            <ActionForm action={appUserSetCities} hidden={hidden} submitLabel="Save cities" size="sm" className="space-y-2">
              <div className="grid gap-1 sm:grid-cols-2">
                {(u.cities ?? []).map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="zone" value={c.id} defaultChecked={c.mine} className="size-4 accent-[var(--primary)]" /> {c.name}</label>
                ))}
              </div>
            </ActionForm>
          </Panel>
        </div>
      )}

      {tab === "deliveries" && u.kind === "courier" && (
        <Table scroll head={["Order", "Status", "City", "Assigned", "Picked up", "Delivered"]} empty="No deliveries yet.">
          {(u.deliveries ?? []).map((o) => (
            <tr key={String(o.id)}>
              <Td>{ctx.permissions.has("orders.view_all") ? <Link href={`/admin/orders/${o.id}`} className="font-mono text-primary hover:underline">{String(o.order_number)}</Link> : <span className="font-mono">{String(o.order_number)}</span>}
                {o.fail_reason && <span className="block text-xs text-destructive">{String(o.fail_reason)}</span>}</Td>
              <Td><StatusBadge kind="order" status={String(o.status)} /></Td>
              <Td className="text-xs">{String(o.city ?? "—")}</Td>
              <Td className="text-xs">{when(o.assigned_at as string | null)}</Td>
              <Td className="text-xs">{when(o.picked_up_at as string | null)}</Td>
              <Td className="text-xs">{when(o.delivered_at as string | null)}</Td>
            </tr>
          ))}
        </Table>
      )}

      {tab === "shop" && u.kind === "shop" && (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Panel title="Their shop">
            {u.shop ? (
              <dl className="mb-4 space-y-1 text-sm">
                <div><dt className="inline text-muted-foreground">Shop: </dt><dd className="inline font-medium">{String(u.shop.name)}</dd> {u.shop.is_active ? <Badge variant="success">open</Badge> : <Badge variant="secondary">closed</Badge>}</div>
                <div><dt className="inline text-muted-foreground">Address: </dt><dd className="inline">{String(u.shop.address_line)} · {String(u.shop.city ?? "")}</dd></div>
                <div><dt className="inline text-muted-foreground">Phone: </dt><dd className="inline">{String(u.shop.phone ?? "—")}</dd></div>
                <div><dt className="inline text-muted-foreground">Opening hours: </dt><dd className="inline">{String(u.shop.opening_hours ?? "—")}</dd></div>
                <div><dt className="inline text-muted-foreground">Handling fee per order: </dt><dd className="inline">{etb(u.shop.handling_fee_etb as number)}</dd></div>
              </dl>
            ) : <p className="mb-4 text-sm text-destructive">Not linked to a shop: they cannot use the Business app until you choose one.</p>}
            <ActionForm action={setPartnerStaff} hidden={{ profileId: u.id }} submitLabel="Save shop" size="sm" className="space-y-2">
              <select name="shopId" defaultValue={String(u.shop?.id ?? "")} className={fieldClass} aria-label="Shop" data-testid="shop-select">
                <option value="">No shop</option>
                {(u.shops ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}{s.city ? ` · ${s.city}` : ""}</option>)}
              </select>
            </ActionForm>
          </Panel>
          {ctx.permissions.has("partners.manage") && u.shop && <p className="text-sm"><Link href={`/admin/partners/${u.shop.id}`} className="text-primary underline">Open the shop under Users → Shops</Link> (details, payments, billing, documents).</p>}
        </div>
      )}

      {tab === "shop-orders" && u.kind === "shop" && (
        <Table scroll head={["Order", "Status", "At the shop", "Placed"]} empty="No orders for this shop yet.">
          {(u.shop_orders ?? []).map((o) => (
            <tr key={String(o.id)}>
              <Td className="font-mono">{String(o.order_number)}</Td>
              <Td><StatusBadge kind="order" status={String(o.status)} /></Td>
              <Td className="text-xs">{when(o.at_shop_at as string | null)}</Td>
              <Td className="text-xs text-muted-foreground">{when(String(o.created_at))}</Td>
            </tr>
          ))}
        </Table>
      )}

      {tab === "earnings" && !isCustomer && (
        <div className="grid items-start gap-6 xl:grid-cols-[1fr_22rem]">
          <div className="min-w-0 space-y-6">
            {payee && finance && (
              <Panel title="Pay this courier (last pay period)">
                <PayeeCard p={payee} party="courier" periodEnd={finance.period_end} />
              </Panel>
            )}
            {u.kind === "shop" && u.shop && ctx.permissions.has("partners.manage") && (
              <p className="text-sm text-muted-foreground">These are the shop&apos;s earnings. Pay the shop on its page: <Link href={`/admin/partners/${String(u.shop.id)}?tab=payments`} className="text-primary underline">Users → Shops → {String(u.shop.name ?? "the shop")} → Payments</Link>.</p>
            )}
            <Panel title={`To be paid: ${etb(u.unpaid_etb)}`}>
              <Table scroll head={["Order / reason", "Amount", "Earned", "Paid"]} empty="No earnings yet." search={false}>
                {(u.earnings ?? []).map((e) => (
                  <tr key={String(e.id)}>
                    <Td className="text-xs">{e.kind === "adjustment" ? <><span className="font-medium">{Number(e.amount_etb) > 0 ? "Bonus" : "Deduction"}</span> · {String(e.reason ?? "")}</> : <span className="font-mono">{String(e.order_number)}</span>}</Td>
                    <Td className="tabular-nums">{etb(e.amount_etb as number)}</Td>
                    <Td className="text-xs">{when(String(e.earned_at))}</Td>
                    <Td>{e.paid ? <Badge variant="success">paid</Badge> : <Badge variant="outline">to pay</Badge>}</Td>
                  </tr>
                ))}
              </Table>
            </Panel>
            <Panel title="Payments">
              <Table head={["Paid", "Amount", u.kind === "courier" ? "Deliveries" : "Orders", "Reference"]} empty="No payments yet." search={false}>
                {(u.payouts ?? []).map((p, i) => (
                  <tr key={i}><Td className="text-xs">{when(String(p.paid_at))}</Td><Td className="tabular-nums">{etb(p.amount_etb as number)}</Td><Td>{String(p.deliveries ?? p.orders ?? "")}</Td><Td className="font-mono text-xs">{String(p.reference ?? "—")}</Td></tr>
                ))}
              </Table>
              {u.kind === "courier" && !payee && ctx.permissions.has("finance.payouts") && <p className="mt-2 text-xs text-muted-foreground">Nothing to pay for the last pay period (<Link href="/admin/finance?tab=couriers" className="text-primary underline">Users → Payouts due</Link>).</p>}
            </Panel>
          </div>
          <Panel title="Bonus or deduction">
            {u.kind === "shop" && !u.shop ? <p className="text-sm text-muted-foreground">Link them to a shop first.</p> : (
              <ActionForm action={appUserAdjustEarning} hidden={hidden} submitLabel="Record" size="sm" className="space-y-2" resetOnSuccess
                confirm="Record this bonus / deduction? They see it with the reason in their app.">
                <label className="block text-sm">Amount (ETB, use − for a deduction)<input name="amount" inputMode="decimal" required placeholder="50 or -50" className={`${fieldClass} mt-1`} /></label>
                <label className="block text-sm">Reason (they see it)<input name="reason" required minLength={3} maxLength={300} className={`${fieldClass} mt-1`} /></label>
                {u.kind === "shop" && <p className="text-xs text-muted-foreground">Goes to the shop&apos;s earnings ({String(u.shop?.name ?? "")}).</p>}
              </ActionForm>
            )}
          </Panel>
        </div>
      )}

      {tab === "notifications" && u.kind === "courier" && (
        <Panel title="Notifications in the courier app" actions={(u.unread ?? 0) > 0 ? <ActionForm action={appUserMarkRead} hidden={hidden} submitLabel="Mark all as read" size="sm" variant="outline" className="space-y-0" /> : undefined}>
          {(u.notifications ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No notifications.</p> : (
            <ul className="max-h-[60vh] divide-y overflow-y-auto text-sm">
              {(u.notifications ?? []).map((n) => (
                <li key={String(n.id)} className="py-2">
                  <p className={n.read_at ? "" : "font-semibold"}>{String(n.title)} {!n.read_at && <Badge variant="warning" className="ml-1">unread</Badge>}</p>
                  {n.body && <p className="text-xs text-muted-foreground">{String(n.body)}</p>}
                  <p className="text-xs text-muted-foreground">{when(String(n.created_at))}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      {tab === "vehicle" && u.kind === "courier" && (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <div className="space-y-6">
            <Panel title="Vehicle (needed to start work)">
              {u.courier?.vehicle && u.courier.vehicle !== "on_foot"
                ? <p className="text-sm" data-testid="courier-vehicle">{VEHICLE[String(u.courier.vehicle)] ?? String(u.courier.vehicle)}{u.courier.plate_number ? <> · <span className="font-mono">{String(u.courier.plate_number)}</span></> : null}{u.courier.vehicle_make ? ` · ${u.courier.vehicle_make} ${u.courier.vehicle_model ?? ""}` : ""}</p>
                : <p className="text-sm text-destructive" data-testid="courier-no-vehicle">No vehicle — this courier cannot start work until they are given one (a bicycle is enough).</p>}
              {ctx.permissions.has("vehicles.manage") ? (
                <ActionForm action={giveVehicle} hidden={{ courierId: u.id }} submitLabel="Give vehicle" className="mt-3 space-y-3">
                  <Field label="Give a vehicle" hint="Motorcycles, cars and three-wheelers are added under Delivery → Vehicles. A bicycle needs no details.">
                    <select name="vehicle" required defaultValue={choices.find((c) => c.assigned_to === u.id)?.id ?? ""} className={fieldClass} data-testid="vehicle-select">
                      <option value="" disabled>Choose…</option>
                      <option value="new_bicycle">Give a new bicycle</option>
                      {choices.map((c) => <option key={c.id} value={c.id}>{VEHICLE[c.kind] ?? c.kind}{c.plate_number ? ` · ${c.plate_number}` : ""}{c.make ? ` · ${c.make} ${c.model ?? ""}` : ""}{c.assigned_to === u.id ? " (current)" : ""}</option>)}
                      <option value="none">Take the vehicle back</option>
                    </select>
                  </Field>
                </ActionForm>
              ) : <p className="mt-2 text-xs text-muted-foreground">Staff with the “Vehicles” permission give couriers a vehicle.</p>}
            </Panel>
            <Panel title="Phone & driving licence">
              <ActionForm action={saveCourier} hidden={{ courierId: u.id }} submitLabel="Save" className="space-y-3">
                <Field label="Phone (courier app)"><input name="phone" inputMode="tel" defaultValue={u.courier?.phone ? `0${String(u.courier.phone).slice(4)}` : ""} placeholder="0911223344" className={fieldClass} /></Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Driving licence number"><input name="licence_number" maxLength={30} defaultValue={String(u.courier?.licence_number ?? "")} className={`${fieldClass} uppercase`} /></Field>
                  <Field label="Licence valid until"><input name="licence_expiry" type="date" defaultValue={String(u.courier?.licence_expiry ?? "")} className={fieldClass} /></Field>
                </div>
              </ActionForm>
              {[["Insurance", u.courier?.insurance_expiry], ["Driving licence", u.courier?.licence_expiry]].map(([label, d]) => d && new Date(String(d)) < new Date()
                ? <p key={String(label)} className="mt-2 text-sm text-destructive">{label} expired on {String(d)}.</p> : null)}
            </Panel>
          </div>
          <div className="space-y-6">
            {ctx.permissions.has("hr.manage") && <Panel title="Documents">
              {(u.documents ?? []).length === 0 ? <p className="text-sm text-muted-foreground">None.</p> : (
                <ul className="space-y-1 text-sm">{(u.documents ?? []).map((d) => <li key={String(d.id)}>{String(d.title)} <span className="text-xs text-muted-foreground">· {String(d.kind).replaceAll("_", " ")}{d.expires_on ? ` · valid until ${d.expires_on}` : ""}</span></li>)}</ul>
              )}
              <p className="mt-2 text-xs text-muted-foreground">Upload or change: <Link href={`/admin/app-users/${u.id}?tab=hr`} className="text-primary underline">HR details & documents</Link>.</p>
            </Panel>}
          </div>
        </div>
      )}

      {tab === "hr" && !isCustomer && ctx.permissions.has("hr.manage") && <PersonHr profileId={u.id} hr={u.hr ?? null} />}

      {tab === "documents" && canIdentity && (
        <Panel title="Documents" className="max-w-3xl">
          <div data-testid="customer-documents">
            {idDoc ? (
              <dl className="grid gap-2 text-sm sm:grid-cols-2">
                <div><dt className="text-muted-foreground">ID type</dt><dd>{idDoc.id_type === "fayda" ? "Fayda (national ID)" : "Passport"}</dd></div>
                <div><dt className="text-muted-foreground">ID number</dt><dd className="font-mono">{idDoc.id_number}</dd></div>
                <div><dt className="text-muted-foreground">Expires</dt><dd>{idDoc.id_expiry ?? "—"}</dd></div>
                {idDoc.updated_at && <div><dt className="text-muted-foreground">Given</dt><dd>{when(idDoc.updated_at)}</dd></div>}
              </dl>
            ) : <p className="text-sm text-muted-foreground">No ID given. Customers add one under Personal details → ID document when Manage services → Customer ID is on.</p>}
          </div>
        </Panel>
      )}

      {tab === "support" && (
        <Table scroll head={["Ticket", "Subject", "Status", "Opened", "Last message"]} empty="No support tickets.">
          {(u.tickets ?? []).map((t) => (
            <tr key={t.id}>
              <Td>{ctx.permissions.has("support.view") ? <Link href={`/admin/support/${t.id}`} className="font-mono text-primary hover:underline">{t.ticket_number}</Link> : <span className="font-mono">{t.ticket_number}</span>}</Td>
              <Td className="text-sm">{t.subject} <span className="block text-xs text-muted-foreground">{t.category}</span></Td>
              <Td className="capitalize">{t.status.replaceAll("_", " ")}</Td>
              <Td className="text-xs">{when(t.created_at)}</Td>
              <Td className="text-xs">{when(t.last_message_at)}</Td>
            </tr>
          ))}
        </Table>
      )}

      {tab === "devices" && (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Panel title="Sign-in">
            <dl className="space-y-1 text-sm" data-testid="app-user-sign-in">
              <div>Last sign-in: {when(u.last_sign_in_at)}</div>
              <div>Signed in now: {u.sessions > 0 ? `yes (${u.sessions} device${u.sessions === 1 ? "" : "s"}, last active ${when(u.last_session_at)})` : "no"}</div>
              {!isCustomer && <div>Two-step login: {u.two_step ? "set up" : "not set up yet"}</div>}
              {isCustomer && <div>Email confirmed: {u.email_confirmed_at ? when(u.email_confirmed_at) : "not yet"}</div>}
              {u.banned_until && new Date(u.banned_until) > new Date() && <div className="text-destructive">Sign-in blocked</div>}
            </dl>
            {u.sessions > 0 && (
              <ActionForm action={signOutUser} hidden={hidden} submitLabel="Sign out everywhere" variant="destructive" size="sm" className="mt-3"
                confirm="Sign this person out on every device? They must sign in again." />
            )}
          </Panel>
          <Panel title="Phone alerts (devices)">
            {u.devices.length === 0 ? <p className="text-sm text-muted-foreground">Phone alerts are not turned on on any device.</p> : (
              <ul className="divide-y text-sm" data-testid="app-user-devices">
                {u.devices.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="min-w-0 flex-1 break-words text-xs">{d.user_agent ?? "Unknown device"}<span className="block text-muted-foreground">since {when(d.created_at)}{d.last_used_at ? ` · last alert ${when(d.last_used_at)}` : ""}</span></span>
                    <ActionForm action={appUserRemoveDevice} hidden={{ userId: u.id, deviceId: d.id }} submitLabel="Remove" size="sm" variant="outline" className="space-y-0"
                      confirm="Stop phone alerts on this device?" />
                  </li>
                ))}
              </ul>
            )}
            <h3 className="mt-4 text-sm font-medium">App installed on</h3>
            {u.installs.length === 0 ? <p className="text-sm text-muted-foreground">No installed app recorded.</p> : (
              <ul className="text-xs">{u.installs.map((i, n) => <li key={n}>{i.platform} · since {when(i.first_seen)} · last opened {when(i.last_seen)} · {i.opens} opens</li>)}</ul>
            )}
          </Panel>
        </div>
      )}

      {tab === "activity" && (
        <Frame search="Search this person's activity…">
          {(u.activity ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No activity recorded yet.</p> : (
            <ol className="space-y-3">
              {(u.activity ?? []).map((x, i) => {
                const m = x.metadata ?? {};
                const extra = [
                  typeof m.reason === "string" && m.reason ? `Reason: ${m.reason}` : null,
                  m.amount_etb !== undefined ? `${Number(m.amount_etb) > 0 ? "+" : ""}${etb(Number(m.amount_etb))}` : null,
                  typeof m.cities === "string" ? `Cities: ${m.cities}` : null,
                  typeof m.order_number === "string" ? m.order_number : null,
                ].filter(Boolean);
                return (
                  <li key={`${x.at}-${i}`} data-row className="flex flex-col gap-0.5 text-sm sm:flex-row sm:gap-3">
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums sm:w-36">{when(x.at)}</span>
                    <div className="min-w-0">
                      <p><span className="font-medium">{actionLabel(x.action)}</span>{extra.length > 0 && <span className="text-muted-foreground"> · {extra.join(" · ")}</span>}</p>
                      {x.by && <p className="text-xs text-muted-foreground">by {x.by}</p>}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </Frame>
      )}

      {tab === "manage" && (
        <div className="grid items-start gap-6 lg:grid-cols-2" data-testid="app-user-manage">
          <Panel title="Password & sign-in">
            <div className="space-y-5">
              {isCustomer ? (
                <>
                  {active && (
                    <ActionForm action={setTemporaryPassword} hidden={hidden} submitLabel="Give a temporary password" variant="outline" size="sm" keepSuccess
                      confirm="Give this customer a temporary password? Their current password stops working.">
                      <p className="text-xs text-muted-foreground">{phoneLogin ? "Phone account (no email): " : ""}You see the password once — tell it to them by phone; they choose their own at the next sign-in.</p>
                    </ActionForm>
                  )}
                  {active && !phoneLogin && (u.email_confirmed_at ? (
                    <ActionForm action={sendCustomerPasswordReset} hidden={hidden} submitLabel="Send password reset email" variant="outline" size="sm">
                      <p className="text-xs text-muted-foreground">They get an email with a link to choose a new password.</p>
                    </ActionForm>
                  ) : (
                    <ActionForm action={resendCustomerInvite} hidden={hidden} submitLabel="Send invitation again" variant="outline" size="sm">
                      <p className="text-xs text-muted-foreground">Email not confirmed yet: sends an invitation with a link to set a password.</p>
                    </ActionForm>
                  ))}
                </>
              ) : (
                <>
                  <ActionForm action={appUserTempPassword} hidden={hidden} submitLabel="Give a temporary password" variant="outline" size="sm" keepSuccess
                    confirm="Give a new temporary password? Their current password stops working.">
                    <p className="text-xs text-muted-foreground">You see it once — tell it to them by phone.</p>
                  </ActionForm>
                  {u.two_step && (
                    <ActionForm action={appUserResetTwoStep} hidden={hidden} submitLabel="Reset two-step login" variant="outline" size="sm"
                      confirm="Reset their two-step login? They set up their authenticator again at the next sign-in (lost phone).">
                      <p className="text-xs text-muted-foreground">For a lost or new phone.</p>
                    </ActionForm>
                  )}
                </>
              )}
              <ActionForm action={signOutUser} hidden={hidden} submitLabel="Sign out everywhere" variant="outline" size="sm"
                confirm="Sign this person out on every device? They must sign in again." />
              {u.devices.length > 0 && (
                <ActionForm action={appUserRemoveDevice} hidden={{ userId: u.id, deviceId: "" }} submitLabel={`Remove all phone-alert devices (${u.devices.length})`} variant="outline" size="sm"
                  confirm="Stop phone alerts on all their devices?" />
              )}
            </div>
          </Panel>
          <Panel title="Access">
            <div className="space-y-5">
              {active ? (
                <ActionForm action={isCustomer ? setCustomerActive : appUserSetActive} hidden={{ ...hidden, active: "false" }} submitLabel="Deactivate account" variant="destructive" size="sm"
                  confirm={`Deactivate this account? They are signed out and cannot use the ${u.kind === "customer" ? "shop" : u.kind === "courier" ? "courier app" : "Business app"}.`}>
                  <label className="block text-sm">Reason (kept in the activity log)<textarea name="reason" required minLength={3} maxLength={500} rows={2} className={`${fieldClass} mt-1`} /></label>
                </ActionForm>
              ) : (
                <ActionForm action={isCustomer ? setCustomerActive : appUserSetActive} hidden={{ ...hidden, active: "true" }} submitLabel="Reactivate account" size="sm">
                  <p className="text-xs text-muted-foreground">They can sign in and use their app again.</p>
                </ActionForm>
              )}
              {(isCustomer ? (u.order_count ?? 0) === 0 : (u.delivery_count ?? 0) === 0) ? (
                <ActionForm action={isCustomer ? deleteCustomer : appUserDelete} hidden={hidden} submitLabel="Delete account" variant="destructive" size="sm"
                  confirm={`Permanently delete ${loginLabel(u.email)}? This cannot be undone.`}>
                  <p className="text-xs text-muted-foreground">{isCustomer ? "Removes the account and its saved details." : "They can no longer sign in; their name stays in the history."} Only possible without orders.</p>
                </ActionForm>
              ) : (
                <p className="text-xs text-muted-foreground" data-testid="no-delete">{isCustomer ? "This customer has orders" : "This courier has deliveries"}, so the account cannot be deleted (the history must be kept). Deactivate it instead.</p>
              )}
            </div>
          </Panel>
        </div>
      )}
    </>
  );
}
