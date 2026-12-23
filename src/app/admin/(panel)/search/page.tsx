import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Panel } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { parseOrderSearch } from "@/lib/admin/search";
import { matchPlaces, searchPlaces } from "@/lib/admin/search-index";
import { requireAdmin } from "@/lib/auth/guards";
import type { Permission } from "@/lib/auth/permissions";
import { sanitizeSearchTerm } from "@/lib/catalog/search";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { QUEUE_LEVELS, QUEUE_PERMISSION, QUEUE_SHORT } from "@/lib/tickets/queues";

export const metadata: Metadata = { title: "Search" };

type Hit = { href: string; title: string; sub?: string; badge?: string };
const LIMIT = 8;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Top-bar search across the admin portal: sections and features, orders, products, customers, couriers, shop users,
 * staff, partner shops and tickets. Each kind is searched only with the permission for it (the database checks again).
 */
export default async function AdminSearchPage({ searchParams }: PageProps<"/admin/search">) {
  const ctx = await requireAdmin();
  const has = (p: Permission) => ctx.permissions.has(p);
  const raw = (first((await searchParams).q) ?? "").trim().slice(0, 60);
  const term = sanitizeSearchTerm(raw);
  const places = raw ? matchPlaces(searchPlaces(has, ctx.role === "super_admin"), raw) : [];
  const supabase = await createSupabaseServerClient();
  const memberId = /^\d{6}$/.test(raw) ? raw : null;

  const none = Promise.resolve([] as Hit[]);
  const orders = async (): Promise<Hit[]> => {
    if (!(has("orders.view_all") || has("orders.view_assigned"))) return [];
    const s = parseOrderSearch(raw);
    if (!s) return [];
    let q = supabase.from("orders").select("id, order_number, customer_name, status, payment_status").order("created_at", { ascending: false }).limit(LIMIT);
    q = s.kind === "number" ? q.eq("order_number", s.value) : s.kind === "phone" ? q.eq("customer_phone", s.value) : q.ilike("customer_name", `%${s.value}%`);
    const { data } = await q;
    return (data ?? []).map((o) => ({ href: `/admin/orders/${o.id}`, title: o.order_number, sub: o.customer_name ?? "", badge: `${o.status} · ${o.payment_status}` }));
  };
  const products = async (): Promise<Hit[]> => {
    if (!has("products.view") || term.length < 2) return [];
    const { data } = await supabase.from("products").select("id, name_en, sku, status, shop:partner_shops(name, is_house)")
      .or(`name_en.ilike.*${term}*,name_am.ilike.*${term}*,sku.ilike.*${term}*`).neq("status", "archived").limit(LIMIT);
    return (data ?? []).map((p) => ({ href: `/admin/products/${p.id}/edit`, title: p.name_en, sub: `SKU ${p.sku} · ${p.shop?.name ?? ""}${p.shop?.is_house ? " (own store)" : ""}`, badge: p.status }));
  };
  const customers = async (): Promise<Hit[]> => {
    if (!has("customers.view") || term.length < 2) return [];
    const { data } = await supabase.rpc("admin_customer_accounts", { p_search: raw, p_limit: LIMIT });
    return (data ?? []).filter((c) => !c.is_staff).map((c) => ({ href: `/admin/customers/${c.id}`, title: c.full_name ?? c.email, sub: `${c.member_id ?? ""} · ${c.email}${c.phone ? ` · ${c.phone}` : ""}`, badge: "Customer" }));
  };
  const appUsers = async (kind: "courier" | "shop"): Promise<Hit[]> => {
    if (!has("app_users.manage") || term.length < 2) return [];
    const { data } = await supabase.rpc("admin_app_users", { p_kind: kind, p_search: raw, p_limit: LIMIT });
    return (data ?? []).map((u) => ({ href: `/admin/app-users/${u.id}`, title: u.full_name, sub: `${u.member_id ?? ""} · ${u.email ?? ""}${u.info ? ` · ${u.info}` : ""}`, badge: kind === "courier" ? "Courier" : "Shop user" }));
  };
  const staff = async (): Promise<Hit[]> => {
    if (!has("staff.manage") || term.length < 2) return [];
    const { data } = await supabase.from("profiles").select("id, full_name, is_active, role:admin_roles(name, audience)")
      .ilike("full_name", `%${term}%`).is("removed_at", null).limit(LIMIT * 2);
    return (data ?? []).filter((p) => (p.role?.audience ?? "staff") === "staff").slice(0, LIMIT)
      .map((p) => ({ href: has("hr.manage") ? `/admin/staff/${p.id}` : "/admin/permissions?tab=people", title: p.full_name, sub: p.role?.name ?? "", badge: p.is_active ? "Staff" : "Staff · off" }));
  };
  const shops = async (): Promise<Hit[]> => {
    if (!(has("partners.manage") || has("orders.manage")) || term.length < 2) return [];
    const { data } = await supabase.rpc("admin_partner_shops");
    const t = term.toLowerCase();
    return (data ?? []).filter((s) => `${s.name} ${s.city ?? ""} ${s.phone ?? ""}`.toLowerCase().includes(t)).slice(0, LIMIT)
      .map((s) => ({ href: has("partners.manage") ? `/admin/partners/${s.id}` : "/admin/partners", title: s.name, sub: `${s.city ?? ""} · ${s.address_line}`, badge: s.is_active ? "Shop" : "Shop · closed" }));
  };
  const tickets = async (): Promise<Hit[]> => {
    if (term.length < 2) return [];
    if (has("support.view")) {
      const { data } = await supabase.rpc("admin_support_tickets", { p_search: raw, p_limit: LIMIT });
      return (data ?? []).map((t) => ({ href: `/service/customer/${t.id}`, title: `${t.ticket_number} — ${t.subject}`, sub: t.customer_name ?? "", badge: t.status }));
    }
    const levels = QUEUE_LEVELS.filter((l) => has(QUEUE_PERMISSION[l] as Permission));
    const lists = await Promise.all(levels.map((l) => supabase.rpc("admin_ticket_queue", { p_level: l, p_state: "active", p_search: raw })
      .then(({ data }) => (data ?? []).slice(0, LIMIT).map((t) => ({ href: `/service/customer/${t.id}`, title: `${t.ticket_number} — ${t.subject}`, sub: t.requester ?? "", badge: `${QUEUE_SHORT[l]} · ${t.status}` })))));
    return lists.flat().slice(0, LIMIT);
  };

  const [o, p, c, cr, su, st, sh, tk] = raw
    ? await Promise.all([orders(), products(), customers(), appUsers("courier"), appUsers("shop"), staff(), shops(), tickets()].map((x) => x.catch(() => [] as Hit[])))
    : await Promise.all(Array.from({ length: 8 }, () => none));
  const groups: { title: string; hits: Hit[]; testId: string }[] = [
    { title: "Orders", hits: o, testId: "search-orders" },
    { title: "Products", hits: p, testId: "search-products" },
    { title: "Customers", hits: c, testId: "search-customers" },
    { title: "Couriers", hits: cr, testId: "search-couriers" },
    { title: "Shop users", hits: su, testId: "search-shop-users" },
    { title: "Staff", hits: st, testId: "search-staff" },
    { title: "Partner shops", hits: sh, testId: "search-shops" },
    { title: "Tickets", hits: tk, testId: "search-tickets" },
  ].filter((g) => g.hits.length > 0);
  const total = places.length + groups.reduce((s, g) => s + g.hits.length, 0);
  const canUserId = memberId && (["customers.view", "staff.manage", "security.manage", "support.view", "app_users.manage"] as Permission[]).some(has);

  return (
    <>
      <PageHeader title="Search" description={raw ? `${total} result${total === 1 ? "" : "s"} for “${raw}” — only what you have permission for.` : "Type in the search bar at the top: a page or feature, a product, a person (name, email, phone, User ID), an order number, a shop or a ticket."} />
      <form method="get" role="search" className="mb-4 flex max-w-xl gap-2">
        <input name="q" defaultValue={raw} maxLength={60} autoFocus placeholder="Search everything…" aria-label="Search everything"
          className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" />
      </form>
      {raw && total === 0 && !canUserId && <p className="text-sm text-muted-foreground" data-testid="search-empty">Nothing found. Try fewer or other words.</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        {canUserId && (
          <Panel title="User ID">
            <Link href={`/admin/users/${memberId}`} className="font-mono font-medium text-primary hover:underline" data-testid="search-user-id">Open User ID {memberId}</Link>
          </Panel>
        )}
        {places.length > 0 && (
          <Panel title="Pages & features">
            <ul className="divide-y text-sm" data-testid="search-places">
              {places.map((x) => (
                <li key={x.href} className="py-1.5"><Link href={x.href} className="font-medium text-primary hover:underline">{x.label}</Link>
                  <span className="ml-2 text-xs text-muted-foreground">{x.where}</span></li>
              ))}
            </ul>
          </Panel>
        )}
        {groups.map((g) => (
          <Panel key={g.title} title={g.title}>
            <ul className="divide-y text-sm" data-testid={g.testId}>
              {g.hits.map((h, i) => (
                <li key={`${h.href}-${i}`} className="flex flex-wrap items-center gap-2 py-1.5">
                  <span className="min-w-0 flex-1"><Link href={h.href} className="font-medium text-primary hover:underline">{h.title}</Link>
                    {h.sub && <span className="block truncate text-xs text-muted-foreground">{h.sub}</span>}</span>
                  {h.badge && <Badge variant="outline">{h.badge}</Badge>}
                </li>
              ))}
            </ul>
          </Panel>
        ))}
      </div>
    </>
  );
}
