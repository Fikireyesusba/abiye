import { NextResponse } from "next/server";
import { isAuthorizedCron } from "@/lib/security/cron";
import { recordCronRun } from "@/lib/security/events";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

/**
 * Daily storage maintenance:
 *   1. deletes payment receipts that were never attached to a payment (upload started, form abandoned)
 *      once they are older than a day;
 *   2. removes security events older than 180 days and Telegram feed messages that were never sent.
 */
export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const db = getSupabaseAdmin();

  let orphans = 0;
  const { data: stale, error: orphanError } = await db.rpc("storage_orphans", { p_min_age: "1 day", p_limit: 500 });
  if (orphanError) {
    console.error("[cron] orphan query failed:", orphanError.message);
  } else {
    const paths = (stale ?? []).filter((o) => o.bucket === "payment-receipts").map((o) => o.name);
    if (paths.length) {
      const { error: rmError } = await db.storage.from("payment-receipts").remove(paths);
      if (rmError) console.error("[cron] orphan removal failed (payment-receipts):", rmError.message);
      else orphans = paths.length;
    }
  }
  // Security events older than 180 days are removed.
  const { data: purged } = await db.rpc("purge_security_events");
  // Telegram activity-feed messages never sent within 2 days (e.g. Telegram not set up) are dropped.
  await db.rpc("purge_stale_telegram_feed");
  // SMS codes older than 30 days and expired "remember this device" entries (migration 0138).
  await db.rpc("sms_cleanup").then(() => undefined, () => undefined);
  await recordCronRun("storage-maintenance", !orphanError, { orphans, purged_events: purged ?? 0 });
  return NextResponse.json({ orphans, purged_events: purged ?? 0 });
}
