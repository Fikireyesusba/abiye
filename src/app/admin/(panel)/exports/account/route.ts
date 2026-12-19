import { NextResponse } from "next/server";
import { getAdminContext } from "@/lib/auth/guards";
import { buildWorkbook, jsonSheet, XLSX_HEADERS } from "@/lib/admin/xlsx";
import { rateLimit } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { sendExportCopy } from "@/lib/telegram/export-copy";

export const maxDuration = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MEMBER = /^[A-Za-z0-9-]{3,20}$/;
/** The kind of account each box asks for, as the Profile sheet names it. */
const TYPES: Record<string, { account: string; label: string }> = {
  customer: { account: "Customer", label: "customer" },
  courier: { account: "Courier", label: "courier" },
  staff: { account: "Staff", label: "staff member" },
  shop_user: { account: "Shop user", label: "shop user" },
};

/**
 * Everything about one account (by User ID) or one shop in one Excel file, a sheet per kind of data
 * (Reports → Excel exports). public.admin_account_export checks Super Admin + two-step login + the permission.
 */
export async function GET(request: Request) {
  const ctx = await getAdminContext();
  const url = new URL(request.url);
  let member = (url.searchParams.get("member") ?? "").trim();
  const shop = url.searchParams.get("shop") ?? "";
  const typeKey = url.searchParams.get("type") ?? "";
  const type = TYPES[typeKey];
  if (!ctx || ctx.role !== "super_admin" || (typeKey && !type)) return new NextResponse("Not found", { status: 404 });
  if (!(await rateLimit(`export:account:${ctx.userId}`, 30, 3600))) return new NextResponse("Too many exports. Try again later.", { status: 429 });
  const supabase = await createSupabaseServerClient();
  // A customer can also be found by phone or email (one match only).
  if (!shop && typeKey === "customer" && !MEMBER.test(member) && member.length >= 4 && member.length <= 80 && ctx.permissions.has("app_users.manage")) {
    const { data } = await supabase.rpc("admin_app_users", { p_kind: "customer", p_search: member, p_limit: 2 });
    if ((data ?? []).length > 1) return new NextResponse("More than one customer matches. Enter their User ID.", { status: 400 });
    member = data?.[0]?.member_id ?? member;
  }
  if (shop ? !UUID.test(shop) : !MEMBER.test(member)) return new NextResponse(typeKey === "customer" ? "No customer found. Enter their User ID." : "Enter a User ID or choose a shop.", { status: 400 });
  const { data, error } = await supabase.rpc("admin_account_export", shop ? { p_shop: shop } : { p_member: member });
  if (error) {
    const status = error.message.includes("not_found") ? 404 : error.message.includes("forbidden") ? 403 : 500;
    return new NextResponse(status === 404 ? "No account or shop found." : status === 403 ? "You can't export this account." : "Could not export this account.", { status });
  }
  const out = data as { title?: string; sheets?: Record<string, Record<string, unknown>[] | Record<string, unknown> | null> } | null;
  if (!shop && type) {
    const profile = out?.sheets?.Profile;
    const account = String((Array.isArray(profile) ? profile[0] : profile)?.Account ?? "");
    if (account !== type.account) return new NextResponse(`User ID ${member} is not a ${type.label}${account ? ` (it is a ${account.toLowerCase()} account)` : ""}.`, { status: 400 });
  }
  const sheets = Object.entries(out?.sheets ?? {}).map(([name, rows]) => jsonSheet(name, Array.isArray(rows) ? rows : rows ? [rows] : []));
  const { file, rows } = await buildWorkbook(sheets, ctx.fullName);
  await supabase.rpc("admin_log_export", { p_kind: "account", p_metadata: shop ? { shop, rows } : { member, type: typeKey || "any", rows } });
  const label = shop ? `shop-${(out?.title ?? "shop").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "shop"}` : `${typeKey ? typeKey.replace("_", "-") : "account"}-${member}`;
  const name = `${label}-${new Date().toISOString().slice(0, 10)}.xlsx`;
  sendExportCopy(file, name, shop ? `Everything about shop ${out?.title ?? ""}` : `Everything about ${type ? `${type.label} ` : ""}User ID ${member}`, ctx.userId, rows);
  return new NextResponse(file, { headers: XLSX_HEADERS(name) });
}
