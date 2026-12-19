import { NextResponse } from "next/server";
import { getAdminContext } from "@/lib/auth/guards";
import { grafanaDashboard } from "@/lib/monitoring/dashboard";

/** Super Admin: the Grafana dashboard file (Dashboards → New → Import → upload), the same pages as New Relic's. */
export async function GET() {
  const ctx = await getAdminContext();
  if (!ctx || ctx.role !== "super_admin" || !ctx.permissions.has("settings.manage")) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(JSON.stringify(grafanaDashboard(), null, 2), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": 'attachment; filename="abiye-grafana-dashboard.json"', "Cache-Control": "no-store" },
  });
}
