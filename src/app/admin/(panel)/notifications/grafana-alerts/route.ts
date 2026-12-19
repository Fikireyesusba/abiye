import { NextResponse } from "next/server";
import { getAdminContext } from "@/lib/auth/guards";
import { grafanaAlertRules } from "@/lib/monitoring/prometheus";

/** Super Admin: the Grafana alert rules file (Alerting → Alert rules → Import), made from the same alert list. */
export async function GET() {
  const ctx = await getAdminContext();
  if (!ctx || ctx.role !== "super_admin" || !ctx.permissions.has("settings.manage")) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(grafanaAlertRules(), {
    headers: { "Content-Type": "text/yaml; charset=utf-8", "Content-Disposition": 'attachment; filename="abiye-alert-rules.yaml"', "Cache-Control": "no-store" },
  });
}
