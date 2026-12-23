import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import type { NavItem } from "@/components/admin/admin-nav";
import { StaffShell } from "@/components/staff/staff-shell";
import { requireAdmin } from "@/lib/auth/guards";
import { SERVICE_ANY_OF, SERVICE_ROUTES } from "@/lib/auth/permissions";
import { getAdminBadges } from "@/lib/admin/badges";
import { staffAppMetadata } from "@/lib/security/app-meta";
import { surfaceUrl } from "@/lib/security/hosts";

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
  // Only a session opened with the Service portal password (0180).
  if (!ctx.serviceSession) redirect("/admin/login?next=/service");
  if (ctx.role === "courier") redirect("/courier");
  if (ctx.role === "partner") redirect("/business");
  if (!SERVICE_ANY_OF.some((p) => ctx.permissions.has(p))) notFound();
  const items: NavItem[] = SERVICE_ROUTES.filter((r) => r.anyOf.some((p) => ctx.permissions.has(p))).map((r) => ({ href: r.href, label: r.label, group: r.group }));
  // Same address as the admin portal (no SERVICE_HOST yet): a way back.
  if (!surfaceUrl("service")) items.push({ href: "/admin", label: "Admin portal", group: "Other portals" });
  // Abiye Chat (0183) lives on the admin address with the admin sign-in (the proxy sends /admin links there).
  items.push({ href: "/admin/chat", label: "Team chat", group: "Other portals" });
  const badges = getAdminBadges(ctx).catch(() => ({}));
  return (
    <StaffShell ctx={ctx} items={items} badges={badges} brand={{ name: "Abiye Service", home: "/service", letter: "S" }}
      search={{ action: "/service/r", placeholder: "Find INC-, REQ-, CHG- or an old ticket number…" }} help={false}>
      {children}
    </StaffShell>
  );
}
