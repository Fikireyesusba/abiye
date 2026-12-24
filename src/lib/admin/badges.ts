import "server-only";
import type { AdminContext } from "@/lib/auth/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isCustomerAlert, isEmailAlert } from "./security-alerts";

/** Things waiting for an admin's action, per menu entry (only what this role may see; RLS applies). */
export type AdminBadges = Partial<Record<"/service/chat" | "/admin/chat" | "/admin/payments" | "/admin/wallet" | "/admin/orders" | "/admin/notifications" | "/admin/security" | "/admin/inventory" | "/admin/reviews" | "/service/customer"
  | "/admin/approvals" | "/admin/couriers" | "/admin/delivery-monitor" | "/admin/documents" | "/admin/app-users/shop-users" | "/service/internal" | "/admin/product-approvals" | "/service/queues" | "/service/queues/l1" | "/service/queues/l2" | "/service/queues/l3" | "/service/queues/hr" | "/service/queues/finance" | "/admin/applications" | "/admin/promotions" | "/admin/identity" | "/admin/service", number>>;

export async function getAdminBadges(ctx: AdminContext): Promise<AdminBadges> {
  const supabase = await createSupabaseServerClient();
  const count = (q: PromiseLike<{ count: number | null }>) => Promise.resolve(q).then((r) => r.count ?? 0, () => 0);
  const has = (p: Parameters<AdminContext["permissions"]["has"]>[0]) => ctx.permissions.has(p);
  const rpcLen = (q: PromiseLike<{ data: unknown }>, keep: (r: Record<string, unknown>) => boolean = () => true) =>
    Promise.resolve(q).then((r) => (Array.isArray(r.data) ? (r.data as Record<string, unknown>[]).filter(keep).length : 0), () => 0);
  const [payments, wallet, orders, notifications, security, lowStock, reviews, support, approvals, dispatch, late, expiring, unlinked, internal, productApprovals, queues, applications, shopPromos, identity] = await Promise.all([
    // Receipts waiting to be checked against the bank account.
    has("payments.view") ? count(supabase.from("payment_submissions").select("id", { count: "exact", head: true }).eq("status", "pending")) : 0,
    // Wallet top-ups waiting to be checked against the bank account.
    has("wallet.manage") ? count(supabase.from("wallet_topups").select("id", { count: "exact", head: true }).eq("status", "pending")) : 0,
    // Paid orders waiting to be processed (staff: only orders assigned to them, via RLS).
    has("orders.view_all") || has("orders.view_assigned")
      ? count(supabase.from("orders").select("id", { count: "exact", head: true }).eq("status", "confirmed")) : 0,
    // Telegram notifications that failed permanently (among the most recent 200).
    has("settings.manage")
      ? Promise.resolve(supabase.rpc("admin_notifications", { p_limit: 200 })).then((r) => (r.data ?? []).filter((n) => n.status === "dead" && !n.last_error?.startsWith("skipped")).length, () => 0)
      : 0,
    // High-risk emails (failed admin sign-ins / codes) from the last 24 h that are not blocked yet.
    // Active security alerts (same as Security → Active alerts): high-risk emails + suspicious customers not yet reviewed / blocked.
    has("audit.view")
      ? Promise.all([
          Promise.resolve(supabase.rpc("admin_suspicious_emails", { p_days: 7 })).then((r) => (r.data ?? []).filter(isEmailAlert).length, () => 0),
          Promise.resolve(supabase.rpc("admin_suspicious_customers", { p_days: 30 })).then((r) => (r.data ?? []).filter(isCustomerAlert).length, () => 0),
        ]).then(([a, b]) => a + b)
      : 0,
    // Active products at or below their low-stock level (incl. sold out).
    has("inventory.manage") ? Promise.resolve(supabase.rpc("admin_low_stock_count")).then((r) => Number(r.data ?? 0), () => 0) : 0,
    // Product reviews waiting for approval.
    has("reviews.manage") ? Promise.resolve(supabase.rpc("admin_product_reviews", { p_status: "pending", p_limit: 500 })).then((r) => (r.data ?? []).length, () => 0) : 0,
    // Support tickets waiting for staff (new, or the customer answered).
    has("support.view") ? count(supabase.from("support_tickets").select("id", { count: "exact", head: true }).eq("status", "open")) : 0,
    // New customer accounts waiting for approval.
    has("customers.approve") ? rpcLen(supabase.rpc("admin_pending_customers")) : 0,
    // Paid delivery / partner-shop orders without a courier.
    has("orders.manage") ? rpcLen(supabase.rpc("admin_dispatch_orders")) : 0,
    // Late deliveries + orders locked by wrong PINs.
    has("couriers.manage") || has("orders.manage") || has("partners.manage")
      ? Promise.resolve(supabase.rpc("admin_delivery_monitor", { p_events: 10 })).then((r) => {
          const m = r.data as { overdue?: unknown[]; counts?: { locked?: number } } | null;
          return (m?.overdue?.length ?? 0) + Number(m?.counts?.locked ?? 0);
        }, () => 0)
      : 0,
    // Documents, vehicle insurance / Bolo, couriers' licences expired or expiring within 30 days.
    has("documents.manage") || has("hr.manage") ? rpcLen(supabase.rpc("admin_expiring", { p_days: 30 })) : 0,
    // Shop users not linked to a shop yet (they cannot use the Business app): App users → Shop users.
    has("app_users.manage") ? Promise.resolve(supabase.rpc("admin_app_user_counts")).then((r) => Number((r.data as { shop_unlinked?: number } | null)?.shop_unlinked ?? 0), () => 0) : 0,
    // Internal requests: my tickets with a new answer + open engineering tickets + approvals waiting for the Super Admin.
    has("internal_tickets.create") || has("internal_tickets.engineering")
      ? Promise.resolve(supabase.rpc("internal_ticket_counts")).then((r) => {
          const c = (r.data ?? {}) as Record<string, number | null>;
          return Number(c.my_new_replies ?? 0) + Number(c.engineering_open ?? 0) + Number(c.approvals_pending ?? 0);
        }, () => 0)
      : 0,
    // Marketplace: shop products, changes and photos waiting for approval.
    has("products.approve") ? Promise.resolve(supabase.rpc("admin_product_approval_count")).then((r) => Number(r.data ?? 0), () => 0) : 0,
    // Ticket queues (0182): open tickets per queue (every queue is visible); the total counts the queues this person works.
    has("support.view") || has("support.manage") || has("queue.level_one") || has("queue.level_two") || has("queue.level_three") || has("queue.hr") || has("queue.finance")
      ? Promise.resolve(supabase.rpc("admin_ticket_counts")).then((r) => (r.data ?? {}) as Record<string, number | null>, () => ({} as Record<string, number | null>))
      : ({} as Record<string, number | null>),
    // New shop / courier applications from the website (RLS shows only the kinds this role manages).
    has("partners.manage") || has("couriers.manage")
      ? count(supabase.from("partner_applications").select("id", { count: "exact", head: true }).eq("status", "new")) : 0,
    // Shop promotion codes waiting for Abiye's approval.
    has("promotions.manage")
      ? count(supabase.from("promotions").select("id", { count: "exact", head: true }).not("shop_id", "is", null).eq("review_status", "pending")) : 0,
    // Identity checks (selfie + ID) waiting for review.
    has("identity.verify") ? count(supabase.from("identity_checks").select("id", { count: "exact", head: true }).eq("status", "pending")) : 0,
  ]);
  // Team chat: unread messages from colleagues (office staff in the admin and service portals).
  const chat = !ctx.hrSession && ctx.role && ctx.role !== "courier" && ctx.role !== "partner"
    ? await Promise.resolve(supabase.rpc("chat_my_rooms")).then((r) => ((r.data as { rooms?: { unread: number }[] } | null)?.rooms ?? []).reduce((n, x) => n + Number(x.unread ?? 0), 0), () => 0)
    : 0;
  const queueTotal = (has("queue.level_one") || has("support.manage") ? Number(queues.l1 ?? 0) : 0) + (has("queue.level_two") ? Number(queues.l2 ?? 0) : 0)
    + (has("queue.level_three") ? Number(queues.l3 ?? 0) : 0) + (has("queue.hr") ? Number(queues.l4 ?? 0) : 0) + (has("queue.finance") ? Number(queues.l5 ?? 0) : 0);
  return { "/service/chat": chat, "/admin/chat": chat, "/admin/payments": payments, "/admin/wallet": wallet, "/admin/orders": orders, "/admin/notifications": notifications, "/admin/security": security, "/admin/inventory": lowStock, "/admin/reviews": reviews, "/service/customer": support,
    "/admin/approvals": approvals, "/admin/couriers": dispatch, "/admin/delivery-monitor": late, "/admin/documents": expiring, "/admin/app-users/shop-users": unlinked, "/service/internal": internal, "/admin/product-approvals": productApprovals, "/service/queues": queueTotal, "/admin/service": (support ?? 0) + (internal ?? 0) + queueTotal,
    "/service/queues/l1": Number(queues.l1 ?? 0), "/service/queues/l2": Number(queues.l2 ?? 0), "/service/queues/l3": Number(queues.l3 ?? 0),
    "/service/queues/hr": Number(queues.l4 ?? 0), "/service/queues/finance": Number(queues.l5 ?? 0), "/admin/applications": applications, "/admin/promotions": shopPromos, "/admin/identity": identity };
}
