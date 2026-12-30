import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import type { NavItem } from "@/components/admin/admin-nav";
import { StaffShell } from "@/components/staff/staff-shell";
import { requireAdmin } from "@/lib/auth/guards";
import { SERVICE_ANY_OF, SERVICE_ROUTES } from "@/lib/auth/permissions";
import { getAdminBadges } from "@/lib/admin/badges";
import { ChatNotifier } from "@/components/chat/chat-notifier";
import { chatNotifyPoll } from "@/lib/chat/actions";
import { staffAppMetadata } from "@/lib/security/app-meta";
import { surfaceUrl } from "@/lib/security/hosts";

/** Office staff (not couriers / shop users, who never reach this layout). */
const CHAT_ROLES_OK = (role: string | null | undefined) => !!role && role !== "courier" && role !== "partner";

const BASE_METADATA: Metadata = { title: { default: "Service", template: "%s · Abiye Service" }, robots: { index: false, follow: false } };
export async function generateMetadata(): Promise<Metadata> {
  return staffAppMetadata(BASE_METADATA);
}

/**
 * Service portal (0177): service.abiye.site, or /service on the staff and Super Admin addresses until SERVICE_HOST is set.
 * Incidents, requests and changes for staff, plus the customer / courier / shop ticket queues. Presentation only: every
 * page and action checks permissions itself.
 */
export default async function ServiceLayout({ children }: LayoutProps<"/service">) {
  const ctx = await requireAdmin();
  if (ctx.hrSession) redirect("/hr");
  // Only a session opened at the Service portal sign-in (0180, 0190; same password as the other portals).
  if (!ctx.serviceSession) redirect("/admin/login?next=/service");
  if (ctx.role === "courier") redirect("/courier");
  if (ctx.role === "partner") redirect("/business");
  // Team chat (0186) is for every office staff member, so the portal opens for them even without ticket permissions
  // (they see only the chat; every other page checks its own permission).
  const ticketAccess = SERVICE_ANY_OF.some((p) => ctx.permissions.has(p));
  if (!ticketAccess && !CHAT_ROLES_OK(ctx.role)) notFound();
  const items: NavItem[] = SERVICE_ROUTES.filter((r) => r.anyOf.some((p) => ctx.permissions.has(p))).map((r) => ({ href: r.href, label: r.label, group: r.group }));
  items.splice(ticketAccess ? 1 : 0, 0, { href: "/service/chat", label: "Team chat", group: "" },
    { href: "/service/chat/directory", label: "Directory", group: "" }); // 0195: everyone's work contact card
  // Same address as the admin portal (no SERVICE_HOST yet): a way back.
  if (!surfaceUrl("service")) items.push({ href: "/admin", label: "Admin portal", group: "Other portals" });
  const badges = getAdminBadges(ctx).catch(() => ({}));
  return (
    <StaffShell ctx={ctx} items={items} badges={badges} brand={{ name: "Abiye Service", home: ticketAccess ? "/service" : "/service/chat", letter: "S" }}
      search={{ action: "/service/r", placeholder: "Find INC-, REQ-, CHG- or an old ticket number…" }} help={false}>
      {CHAT_ROLES_OK(ctx.role) && <ChatNotifier poll={chatNotifyPoll} />}
      {children}
    </StaffShell>
  );
}
