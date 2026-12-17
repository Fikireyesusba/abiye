import { NextResponse } from "next/server";
import { getAdminContext } from "@/lib/auth/guards";
import { newRelicDashboard } from "@/lib/monitoring/dashboard";

/** Super Admin: the New Relic dashboard file with their account ID filled in (Dashboards → Import dashboard → paste). */
export async function GET(request: Request) {
  const ctx = await getAdminContext();
  if (!ctx || ctx.role !== "super_admin" || !ctx.permissions.has("settings.manage")) return new NextResponse("Not found", { status: 404 });
  const account = new URL(request.url).searchParams.get("account") ?? "";
  if (!/^\d{4,12}$/.test(account)) return new NextResponse("Enter your New Relic account ID (digits only).", { status: 400 });
  return new NextResponse(JSON.stringify(newRelicDashboard(Number(account)), null, 2), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": 'attachment; filename="abiye-newrelic-dashboard.json"', "Cache-Control": "no-store" },
  });
}
