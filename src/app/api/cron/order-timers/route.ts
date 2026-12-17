import { NextResponse } from "next/server";
import { isAuthorizedCron } from "@/lib/security/cron";
import { dispatchCustomerPush } from "@/lib/push/dispatch";
import { dispatchNotifications } from "@/lib/telegram/dispatch";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export const maxDuration = 30;

/**
 * Order timers (0139): ends courier rings that were not answered (rings the next courier) and alerts the operations
 * team about shops that did not accept in time. The apps already run this while they are open; an outside scheduler
 * may also call it every minute (Authorization: Bearer CRON_SECRET) so it works when nobody has an app open.
 */
export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const db = getSupabaseAdmin();
  const [flow, monitor] = await Promise.all([
    db.rpc("order_flow_tick").then((r) => Number(r.data ?? 0), () => 0),
    db.rpc("delivery_monitor_tick").then((r) => Number(r.data ?? 0), () => 0),
  ]);
  if (flow + monitor > 0) await Promise.allSettled([dispatchNotifications(20), dispatchCustomerPush(20)]);
  return NextResponse.json({ ok: true, flow, monitor });
}
