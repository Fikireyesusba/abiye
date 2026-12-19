import type { Metadata } from "next";
import { isPhoneLogin, loginLabel } from "@/lib/account/phone-login";
import { SignInPanel } from "@/components/admin/sign-in-panel";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { Frame, PageHeader, Panel, SubTabs, Table, Td, fieldClass, pickTab } from "@/components/admin/ui";
import { StatusBadge } from "@/components/status/status-badge";
import { Badge } from "@/components/ui/badge";
import { actionLabel, describeChanges } from "@/lib/admin/activity";
import { assignPromotion, createPersonalCode, unassignPromotion } from "@/lib/admin/promotion-actions";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { formatETB, toSantim } from "@/lib/money";
import { isGuid } from "@/lib/orders/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatEthiopianPhone } from "@/lib/validation/phone";
import { ageFrom } from "@/lib/age";

export const metadata: Metadata = { title: "Customer" };

export default async function CustomerPage({ params, searchParams }: PageProps<"/admin/customers/[id]">) {
  const ctx = await requirePermission("customers.view");
  const { id } = await params;
  if (!isGuid(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const [{ data: rows }, { data: orders }, { data: activity }] = await Promise.all([
    supabase.rpc("admin_customer_accounts", { p_user_id: id, p_limit: 1 }),
    supabase.from("orders").select("id, order_number, total_etb, status, payment_status, fulfillment_method, city, address_line, created_at")
      .eq("user_id", id).order("created_at", { ascending: false }),
    supabase.rpc("admin_customer_activity", { p_user_id: id, p_limit: 200 }),
  ]);
  const c = rows?.[0];
  if (!c) {
    // Staff accounts are not customers: manage them under Staff.
    const { data: staff } = await supabase.rpc("admin_is_staff_account", { p_user_id: id });
    if (staff) redirect("/admin/staff");
    notFound();
  }
  const verified = (orders ?? []).filter((o) => o.payment_status === "verified").reduce((s, o) => s + Number(o.total_etb), 0);
  // Account management (details, password, access, wallet corrections, delete) lives in App users.
  const canManage = ctx.permissions.has("app_users.manage");
  const { data: person } = await supabase.from("customer_accounts").select("date_of_birth, sex").eq("id", id).maybeSingle();
  // Optional customer ID (only filled while Manage services → Customer ID is on).
  const { data: idRaw } = await supabase.rpc("admin_customer_identity", { p_user_id: id });
  const idDoc = idRaw as { id_type: string; id_number: string; id_expiry: string | null } | null;
  const canPromo = ctx.permissions.has("promotions.manage") && !c.deactivated_at;
  const [{ data: codes }, { data: personal }] = canPromo
    ? await Promise.all([
        supabase.rpc("admin_promotion_customers", { p_user_id: id }),
        supabase.from("promotions").select("id, title_en, code").eq("restricted", true).eq("is_active", true).is("revoked_at", null).order("created_at", { ascending: false }),
      ])
    : [{ data: null }, { data: null }];
  const canWallet = ctx.permissions.has("wallet.manage") && !c.is_staff;
  const [{ data: acct }, { data: ledger }] = canWallet
    ? await Promise.all([
        supabase.from("customer_accounts").select("wallet_balance_etb").eq("id", id).maybeSingle(),
        supabase.from("wallet_ledger").select("id, amount_etb, balance_after_etb, kind, note, created_at").eq("user_id", id).order("id", { ascending: false }).limit(10),
      ])
    : [{ data: null }, { data: null }];
  const giveable = (personal ?? []).filter((p) => !(codes ?? []).some((x) => x.promotion_id === p.id));
    const addresses = [...new Set((orders ?? []).filter((o) => o.address_line).map((o) => `${o.city} — ${o.address_line}`))];

  const TABS = [
    { key: "details", label: "Details" },
    { key: "orders", label: "Orders", count: (orders ?? []).length },
    { key: "activity", label: "Activity", count: (activity ?? []).length },
    ...(canWallet ? [{ key: "wallet", label: "Wallet" }] : []),
    ...(canPromo ? [{ key: "promos", label: "Promo codes", count: (codes ?? []).length }] : []),
  ];
  const tab = pickTab(TABS, (await searchParams).tab);

  return (
    <>
      <Link href="/admin/customers" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Customers</Link>
      <PageHeader title={`User ID ${c.member_id ?? "—"}`} description={`${c.full_name || "No name"} · ${loginLabel(c.email)} · joined ${formatDateTime(c.created_at, "en")}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {c.deactivated_at && <Badge variant="destructive">Deactivated</Badge>}
            {c.is_staff && <Badge variant="secondary">Staff</Badge>}
            {c.email_confirmed_at ? <Badge variant="success">Email confirmed</Badge> : <Badge variant="warning">Email not confirmed</Badge>}
          </div>
        } />
      {c.deactivated_at && (
        <p role="status" className="mb-4 rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          Deactivated {formatDateTime(c.deactivated_at, "en")}{c.deactivated_by_name ? ` by ${c.deactivated_by_name}` : ""}. Reason: {c.deactivation_reason || "—"}.
          This customer cannot sign in or place orders.
        </p>
      )}
      <SubTabs base={`/admin/customers/${c.id}`} tabs={TABS} active={tab} />

      {tab === "details" && (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Panel title="Personal details">
            <dl className="mb-4 grid gap-2 text-sm sm:grid-cols-2">
              <div><dt className="text-muted-foreground">Name</dt><dd className="font-medium">{c.full_name || "—"}</dd></div>
              <div><dt className="text-muted-foreground">{isPhoneLogin(c.email) ? "Sign-in" : "Email (sign-in)"}</dt><dd className="break-all">{isPhoneLogin(c.email)
                ? <span data-testid="phone-account">Phone account — signs in with {loginLabel(c.email)} (no email)</span>
                : <a href={`mailto:${c.email}`} className="text-primary">{c.email}</a>}</dd></div>
              <div><dt className="text-muted-foreground">Phone</dt><dd>{c.phone ? <a href={`tel:${c.phone}`} className="text-primary">{formatEthiopianPhone(c.phone)}</a> : "—"}</dd></div>
              <div><dt className="text-muted-foreground">Date of birth</dt><dd>{person?.date_of_birth ? `${person.date_of_birth} (${ageFrom(person.date_of_birth)} years)` : "—"}</dd></div>
              <div><dt className="text-muted-foreground">Sex</dt><dd>{person?.sex === "female" ? "Female" : person?.sex === "male" ? "Male" : "—"}</dd></div>
              {idDoc && <div data-testid="customer-id"><dt className="text-muted-foreground">{idDoc.id_type === "fayda" ? "Fayda" : "Passport"}</dt><dd className="font-mono">{idDoc.id_number}{idDoc.id_expiry ? <span className="font-sans text-muted-foreground"> · expires {idDoc.id_expiry}</span> : null}</dd></div>}
              <div><dt className="text-muted-foreground">Last sign-in</dt><dd>{c.last_sign_in_at ? formatDateTime(c.last_sign_in_at, "en") : "never"}</dd></div>
            </dl>
            {canManage && !c.is_staff && (
              <p className="text-sm"><Link href={`/admin/app-users/${c.id}`} className="text-primary underline" data-testid="manage-in-app-users">Manage this account in Users → Customers</Link> <span className="text-muted-foreground">(details, password, access, wallet corrections, delete).</span></p>
            )}
          </Panel>
          <div className="space-y-6">
            <SignInPanel ctx={ctx} userId={c.id} memberId={c.member_id} lastSignIn={c.last_sign_in_at} />
            {ctx.permissions.has("analytics.view") && <Panel title="Verified spend"><p className="text-2xl font-semibold">{formatETB(toSantim(verified))}</p></Panel>}
            <Panel title="Delivery addresses" scroll>
              {addresses.length ? <ul className="space-y-2 text-sm">{addresses.map((a) => <li key={a}>{a}</li>)}</ul> : <p className="text-sm text-muted-foreground">None yet.</p>}
            </Panel>
          </div>
        </div>
      )}

      {tab === "orders" && (
        <Table scroll head={["Order", "Total", "Status", "Payment", "Placed"]} empty="No orders yet.">
          {(orders ?? []).map((o) => (
            <tr key={o.id}>
              <Td>{ctx.permissions.has("orders.view_all") ? <Link href={`/admin/orders/${o.id}`} className="text-primary hover:underline">{o.order_number}</Link> : o.order_number}</Td>
              <Td className="tabular-nums">{formatETB(toSantim(o.total_etb))}</Td>
              <Td><StatusBadge kind="order" status={o.status} /></Td>
              <Td><StatusBadge kind="payment" status={o.payment_status} /></Td>
              <Td className="text-xs text-muted-foreground">{formatDateTime(o.created_at, "en")}</Td>
            </tr>
          ))}
        </Table>      )}

      {tab === "activity" && (
        <Frame search="Search this customer's activity…">
          {(activity ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No activity recorded yet.</p> : (
            <ol className="space-y-3">
              {(activity ?? []).map((a, i) => {
                const d = (a.details ?? {}) as Record<string, unknown>;
                const changes = a.action === "profile_updated"
                  ? describeChanges((d.before as unknown) ?? null, (d.after as unknown) ?? null) : [];
                const meta = (d.metadata ?? {}) as Record<string, unknown>;
                const extra = [
                  a.reference,
                  typeof d.total_etb === "number" || typeof d.total_etb === "string" ? formatETB(toSantim(Number(d.total_etb))) : null,
                  typeof d.amount_etb === "number" || typeof d.amount_etb === "string" ? formatETB(toSantim(Number(d.amount_etb))) : null,
                  d.from && d.to ? `${String(d.from).replaceAll("_", " ")} → ${String(d.to).replaceAll("_", " ")}` : null,
                  typeof meta.reason === "string" && meta.reason ? `Reason: ${meta.reason}` : null,
                  typeof meta.code === "string" ? `Code: ${meta.code}` : null,
                  typeof meta.topup_number === "string" ? `${meta.topup_number} · ${formatETB(toSantim(Number(meta.amount_etb)))}` : null,
                  !meta.topup_number && meta.amount_etb !== undefined ? `${Number(meta.amount_etb) > 0 ? "+" : ""}${formatETB(toSantim(Number(meta.amount_etb)))}` : null,
                  typeof d.note === "string" ? `Note: ${d.note}` : null,
                ].filter(Boolean);
                return (
                  <li key={`${a.at}-${i}`} data-row className="flex flex-col gap-0.5 text-sm sm:flex-row sm:gap-3">
                    <span className="shrink-0 text-xs sm:w-36 text-muted-foreground tabular-nums">{formatDateTime(a.at, "en")}</span>
                    <div className="min-w-0">
                      <p>
                        <span className="font-medium">{actionLabel(a.action)}</span>
                        {extra.length > 0 && <span className="text-muted-foreground"> · {extra.join(" · ")}</span>}
                      </p>
                      {a.actor_name && a.actor_name !== "service_role" && <p className="text-xs text-muted-foreground">by {a.actor_name}</p>}
                      {changes.length > 0 && <ul className="mt-1 text-xs break-words text-muted-foreground">{changes.map((x) => <li key={x}>{x}</li>)}</ul>}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </Frame>
      )}

      {tab === "wallet" && canWallet && (
        <Panel title="Wallet balance" className="max-w-2xl">
              <p className="text-2xl font-semibold tabular-nums">{formatETB(toSantim(Number(acct?.wallet_balance_etb ?? 0)))}</p>
              {(ledger ?? []).length > 0 && (
                <ul className="mt-3 max-h-[45vh] divide-y overflow-y-auto text-xs">
                  {(ledger ?? []).map((l) => (
                    <li key={l.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                      <span>{l.kind.replace("_", " ")}{l.note ? ` · ${l.note}` : ""}</span>
                      <span className="tabular-nums">{Number(l.amount_etb) > 0 ? "+" : "−"}{formatETB(toSantim(Math.abs(Number(l.amount_etb))))} → {formatETB(toSantim(Number(l.balance_after_etb)))}</span>
                      <span className="w-full text-muted-foreground">{formatDateTime(l.created_at, "en")}</span>
                    </li>
                  ))}
                </ul>
              )}
              {canManage && <p className="mt-3 text-xs"><Link href={`/admin/app-users/${c.id}?tab=wallet`} className="text-primary underline">Correct the balance (Users → Customers → the customer → Wallet)</Link></p>}
        </Panel>
      )}

      {tab === "promos" && canPromo && (
        <Panel title="Personal promo codes" className="max-w-3xl">
              <div className="space-y-3">
                {(codes ?? []).length === 0 ? <p className="text-sm text-muted-foreground">None.</p> : (
                  <ul className="divide-y text-sm">
                    {(codes ?? []).map((x) => (
                      <li key={x.promotion_id} className="flex flex-wrap items-center gap-2 py-2">
                        <span className="font-mono">{x.code}</span>
                        <span className="text-xs text-muted-foreground">{x.title_en}</span>
                        {x.used && <Badge variant="success">used{x.used_order_number ? ` · ${x.used_order_number}` : ""}</Badge>}
                        {x.reserved && <Badge variant="warning">order waiting for payment</Badge>}
                        {x.revoked && <Badge variant="destructive">revoked</Badge>}
                        {!x.used && !x.reserved && (
                          <ActionForm action={unassignPromotion} hidden={{ promotionId: x.promotion_id, userId: c.id }} submitLabel="Remove" variant="outline" size="sm" className="ml-auto flex items-center gap-2 space-y-0">
                            <input name="reason" required minLength={5} maxLength={300} placeholder="Reason" aria-label="Reason for removing the code" className={`${fieldClass} h-8 w-44`} />
                          </ActionForm>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                <details className="rounded-md border p-3" open>
                  <summary className="cursor-pointer text-sm font-medium">Create &amp; send a new code</summary>
                  <ActionForm action={createPersonalCode} hidden={{ userId: c.id }} submitLabel="Create & send" size="sm" resetOnSuccess className="mt-2 space-y-2" keepSuccess>
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="text-xs">Discount
                        <input name="value" type="number" required min={1} step="0.01" placeholder="e.g. 10" className={`${fieldClass} mt-1 block h-8 w-24`} />
                      </label>
                      <label className="text-xs">Type
                        <select name="discountType" defaultValue="percent" className={`${fieldClass} mt-1 block h-8 w-auto`}>
                          <option value="percent">% off</option><option value="fixed">ETB off</option>
                        </select>
                      </label>
                      <label className="text-xs">Min. order (ETB)
                        <input name="minOrder" type="number" min={0} step="1" placeholder="none" className={`${fieldClass} mt-1 block h-8 w-28`} />
                      </label>
                      <label className="text-xs">Valid for (days)
                        <input name="days" type="number" required min={1} max={365} defaultValue={30} className={`${fieldClass} mt-1 block h-8 w-20`} />
                      </label>
                    </div>
                    <input name="note" maxLength={300} placeholder="Personal message (optional), e.g. Thank you for your loyalty!" aria-label="Personal message" className={`${fieldClass} h-8`} />
                    <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="notify" defaultChecked className="size-4 accent-[var(--primary)]" /> Send it to the customer (email + phone notification)</label>
                    <p className="text-xs text-muted-foreground">A unique code (e.g. NAME-7K2Q) that only this customer can use, once.</p>
                  </ActionForm>
                </details>
                {giveable.length > 0 && (
                  <ActionForm action={assignPromotion} hidden={{ emails: c.email }} submitLabel="Give code" size="sm">
                    <label htmlFor="give-promo" className="text-sm font-medium">Or give an existing personal promotion</label>
                    <select id="give-promo" name="promotionId" required className={fieldClass}>
                      {giveable.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.title_en}</option>)}
                    </select>
                    <input name="note" maxLength={300} placeholder="Personal message (optional)" aria-label="Personal message" className={`${fieldClass} h-8`} />
                    <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="notify" defaultChecked className="size-4 accent-[var(--primary)]" /> Send it to the customer (email + phone notification)</label>
                  </ActionForm>
                )}
              </div>
        </Panel>
      )}

    </>
  );
}
