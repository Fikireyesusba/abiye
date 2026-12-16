import type { Metadata } from "next";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { MarkRead } from "./mark-read";
import { NotificationList } from "./notification-list";

export const metadata: Metadata = { title: "Notifications" };

/** New deliveries, deliveries taken back and payments — newest first; opening the page marks them read. Swipe left to delete, or clear all.
 * Ticket answers are not notifications: they show as a red dot on Profile → Help & tickets. */
export default async function CourierNotificationsPage() {
  const ctx = await requirePermission("deliveries.own");
  const lang = await getAppLang();
  const t = makeT(lang);
  const { data } = await (await createSupabaseServerClient()).from("courier_notifications")
    .select("id, kind, title, body, created_at, read_at").eq("courier_id", ctx.userId).order("id", { ascending: false }).limit(50);
  const rows = data ?? [];
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">{t("Notifications")}</h1>
      {rows.some((r) => !r.read_at) && <MarkRead />}
      <NotificationList rows={rows.map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, created_at: n.created_at, read_at: n.read_at,
        when: formatDateTime(n.created_at, lang) }))} />
    </div>
  );
}
