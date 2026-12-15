import { NextResponse } from "next/server";
import { isAuthorizedCron } from "@/lib/security/cron";
import { dispatchCustomerEmails } from "@/lib/email/dispatch";
import { recordCronRun } from "@/lib/security/events";
import { dispatchCustomerPush } from "@/lib/push/dispatch";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

/** Expires unpaid orders past their payment window and releases reserved stock. */
export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { data, error } = await getSupabaseAdmin().rpc("expire_unpaid_orders");
  if (error) {
    console.error("[cron] expire_unpaid_orders failed:", error.message);
    await recordCronRun("expire-orders", false, { error: "expire failed" });
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
  // Customer emails for the expired orders.
  const emails = Number(data) > 0 ? await dispatchCustomerEmails(50) : null;
  const push = Number(data) > 0 ? await dispatchCustomerPush(50) : null;
  // Tickets waiting for the requester: reminder in the chat after 24 h and 48 h, closed after 72 h (also run by staff activity and the support pages).
  const { data: closed } = await getSupabaseAdmin().rpc("close_stale_tickets");
  // Shop user licences: last month is billed once (taken from each shop's next payment).
  const { data: billed, error: billError } = await getSupabaseAdmin().rpc("bill_shop_licences");
  if (billError) console.error("[cron] bill_shop_licences failed:", billError.message);
  await recordCronRun("expire-orders", true, { expired: data, tickets_closed: closed ?? 0, shops_billed: billed ?? 0 });
  return NextResponse.json({ expired: data, emails, push, tickets_closed: closed ?? 0, shops_billed: billed ?? 0 });
}
