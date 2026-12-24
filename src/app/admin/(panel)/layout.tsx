import { deliveryMonitorSoon } from "@/lib/telegram/dispatch";
import { ChatNotifier } from "@/components/chat/chat-notifier";
import { chatNotifyPoll } from "@/lib/chat/actions";
import type { Metadata } from "next";
import { staffAppMetadata } from "@/lib/security/app-meta";
import { redirect } from "next/navigation";
import type { NavItem } from "@/components/admin/admin-nav";
import { StaffShell } from "@/components/staff/staff-shell";
import { requireAdmin } from "@/lib/auth/guards";
import { ADMIN_ROUTES, SUPER_ADMIN_ONLY } from "@/lib/auth/permissions";
import { getAdminBadges } from "@/lib/admin/badges";

const BASE_METADATA: Metadata = {
  title: { default: "Admin", template: "%s · Abiye Admin" },
  robots: { index: false, follow: false },
};
export async function generateMetadata(): Promise<Metadata> {
  return staffAppMetadata(BASE_METADATA);
}


/**
 * Admin shell. NOTE: this is presentation only — layouts do not re-run on
 * client navigation, so every page and server action performs its own
 * requirePermission() check, and RLS applies to every query.
 */
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const ctx = await requireAdmin();
  // Signed in at the HR portal (0176, 0190): that session works in the HR portal only.
  if (ctx.hrSession) redirect("/hr");
  if (ctx.serviceSession) redirect("/service");
  // Couriers use the courier app only.
  if (ctx.role === "courier") redirect("/courier");
  // Partner shop staff use the Abiye Business app only.
  if (ctx.role === "partner") redirect("/business");
  await deliveryMonitorSoon(); // late deliveries → Telegram (checked at most every 5 minutes)
  // Red / yellow counts load after the page is shown (they never hold the page up).
  const badges = getAdminBadges(ctx).catch(() => ({}));
  // Excel exports are for the Super Admin only.
  const items: NavItem[] = ADMIN_ROUTES.filter((r) => r.anyOf.some((p) => ctx.permissions.has(p)) && (!SUPER_ADMIN_ONLY.includes(r.href) || ctx.role === "super_admin"))
    .map((r) => ({ href: r.href, label: r.label, group: r.group }));
  // Managers (and the Super Admin) supervise their agents (0175).
  if (ctx.role === "manager" || ctx.role === "super_admin") items.splice(1, 0, { href: "/admin/team", label: "My team", group: items[0]?.group });
  // Abiye Chat (0183): every office staff member; it opens in its own full-screen frame.
  items.splice(1, 0, { href: "/admin/chat", label: "Team chat", group: items[0]?.group });
  return (
    <StaffShell ctx={ctx} items={items} badges={badges} search={{ action: "/admin/search", placeholder: "Search pages, products, people, orders…" }}>
      <ChatNotifier poll={chatNotifyPoll} />
      {children}
    </StaffShell>
  );
}
