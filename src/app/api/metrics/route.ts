import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { toPrometheus } from "@/lib/monitoring/prometheus";
import { clientIpKey, rateLimit } from "@/lib/security/rate-limit";
import { surfaceUrl } from "@/lib/security/hosts";
import { getSupabasePublic } from "@/lib/supabase/public";

export const dynamic = "force-dynamic";

/** Token from "Authorization: Bearer <token>" or Basic auth (any user name, the token as password). */
function givenToken(header: string): string {
  if (header.startsWith("Bearer ")) return header.slice(7).trim();
  if (header.startsWith("Basic ")) {
    const decoded = Buffer.from(header.slice(6).trim(), "base64").toString("utf8");
    return decoded.slice(decoded.indexOf(":") + 1).trim(); // a pasted token may carry a space / line break
  }
  return "";
}
const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

const prom = (body: string) => new NextResponse(body, { status: 200, headers: { ...headers, "Content-Type": "text/plain; version=0.0.4; charset=utf-8" } });
const unauthorized = () => new NextResponse("Unauthorized", { status: 401, headers: { ...headers, "WWW-Authenticate": 'Basic realm="metrics"' } });

/**
 * Private metrics link for Grafana Cloud (Prometheus format). Totals only (no customer data).
 * The same numbers New Relic gets (0145). Token: created by the Super Admin in Admin → Notifications → Telegram groups &
 * alerts → Monitoring (only its fingerprint is stored; checked in the database). Requests are limited per address.
 */
export async function GET(request: Request) {
  // Token made in the admin: checked by the database (no secret key needed), after the per-address limit.
  if (!(await rateLimit(`metrics-ip:${await clientIpKey()}`, 180, 3600))) return new NextResponse("Too many requests", { status: 429, headers });
  const given = givenToken(request.headers.get("authorization") ?? "");
  if (given.length < 32 || given.length > 200) return unauthorized();
  const { data, error } = await getSupabasePublic().rpc("metrics_snapshot_for", { p_token: given });
  if (error) return error.message === "forbidden" ? unauthorized() : prom("# TYPE abiye_up gauge\nabiye_up 0\n");
  // Alert links open the Super Admin address (or the main address when the split is not set up).
  return prom(toPrometheus(data as Record<string, unknown>, surfaceUrl("super") ?? getServerEnv().APP_URL));
}
