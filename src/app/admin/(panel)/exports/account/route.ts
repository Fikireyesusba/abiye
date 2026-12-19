import { NextResponse } from "next/server";
import { getAdminContext } from "@/lib/auth/guards";
import { buildWorkbook, jsonSheet, XLSX_HEADERS } from "@/lib/admin/xlsx";
import { rateLimit } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { sendExportCopy } from "@/lib/telegram/export-copy";

export const maxDuration = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MEMBER = /^[A-Za-z0-9-]{3,20}$/;

/**
 * Everything about one account (by User ID) or one shop in one Excel file, a sheet per kind of data
 * (Reports → Excel exports). public.admin_account_export checks Super Admin + two-step login + the permission.
 */
export async function GET(request: Request) {
  const ctx = await getAdminContext();
  const url = new URL(request.url);
  const member = (url.searchParams.get("member") ?? "").trim();
  const shop = url.searchParams.get("shop") ?? "";
  if (!ctx || ctx.role !== "super_admin") return new NextResponse("Not found", { status: 404 });
  if (shop ? !UUID.test(shop) : !MEMBER.test(member)) return new NextResponse("Enter a User ID or choose a shop.", { status: 400 });
  if (!(await rateLimit(`export:account:${ctx.userId}`, 30, 3600))) return new NextResponse("Too many exports. Try again later.", { status: 429 });
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_account_export", shop ? { p_shop: shop } : { p_member: member });
  if (error) {
    const status = error.message.includes("not_found") ? 404 : error.message.includes("forbidden") ? 403 : 500;
    return new NextResponse(status === 404 ? "No account or shop found." : status === 403 ? "You can't export this account." : "Could not export this account.", { status });
  }
  const out = data as { title?: string; sheets?: Record<string, Record<string, unknown>[] | Record<string, unknown> | null> } | null;
  const sheets = Object.entries(out?.sheets ?? {}).map(([name, rows]) => jsonSheet(name, Array.isArray(rows) ? rows : rows ? [rows] : []));
  const { file, rows } = await buildWorkbook(sheets, ctx.fullName);
  await supabase.rpc("admin_log_export", { p_kind: "account", p_metadata: shop ? { shop, rows } : { member, rows } });
  const label = shop ? `shop-${(out?.title ?? "shop").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "shop"}` : `account-${member}`;
  const name = `${label}-${new Date().toISOString().slice(0, 10)}.xlsx`;
  sendExportCopy(file, name, shop ? `Everything about shop ${out?.title ?? ""}` : `Everything about User ID ${member}`, ctx.userId, rows);
  return new NextResponse(file, { headers: XLSX_HEADERS(name) });
}
