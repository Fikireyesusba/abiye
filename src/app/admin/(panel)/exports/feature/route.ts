import { NextResponse } from "next/server";
import { getAdminContext } from "@/lib/auth/guards";
import { FEATURE_BY_KIND } from "@/lib/admin/feature-exports";
import { buildWorkbook, jsonSheet, XLSX_HEADERS } from "@/lib/admin/xlsx";
import { zoneDayStartIso } from "@/lib/datetime";
import { rateLimit } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { sendExportCopy } from "@/lib/telegram/export-copy";

export const maxDuration = 60;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);

/** One Excel file per feature (Reports → Excel exports). The database checks Super Admin + two-step login + the permission. */
export async function GET(request: Request) {
  const ctx = await getAdminContext();
  const url = new URL(request.url);
  const kind = url.searchParams.get("kind") ?? "";
  const def = FEATURE_BY_KIND[kind];
  if (!ctx || ctx.role !== "super_admin" || !def || !def.perms.some((p) => ctx.permissions.has(p))) return new NextResponse("Not found", { status: 404 });
  const from = url.searchParams.get("from") ?? "";
  const to = url.searchParams.get("to") ?? "";
  if (def.dated && (!DAY.test(from) || !DAY.test(to) || to < from)) return new NextResponse("Choose a valid date range.", { status: 400 });
  if (!(await rateLimit(`export:${kind}:${ctx.userId}`, 20, 3600))) return new NextResponse("Too many exports. Try again later.", { status: 429 });
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_feature_export", {
    p_kind: kind,
    p_from: def.dated ? zoneDayStartIso(from) : undefined,
    p_to: def.dated ? zoneDayStartIso(nextDay(to)) : undefined,
  });
  if (error) return new NextResponse(`Could not export ${def.title.toLowerCase()}.`, { status: error.message.includes("forbidden") ? 403 : 500 });
  const { file, rows } = await buildWorkbook([jsonSheet(def.title, (data ?? []) as Record<string, unknown>[])], ctx.fullName);
  await supabase.rpc("admin_log_export", { p_kind: kind, p_metadata: def.dated ? { from, to, rows } : { rows } });
  const name = `${kind}-${def.dated ? `${from}_to_${to}` : new Date().toISOString().slice(0, 10)}.xlsx`;
  sendExportCopy(file, name, def.title, ctx.userId, rows);
  return new NextResponse(file, { headers: XLSX_HEADERS(name) });
}
