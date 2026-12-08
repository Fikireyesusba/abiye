"use server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/guards";
import { rateLimit } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Same allow-list as the database: only real browser push services. */
const PUSH_ENDPOINT = /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com|[a-z0-9-]+\.push\.apple\.com)\//;
const schema = z.object({
  endpoint: z.string().max(1000).regex(PUSH_ENDPOINT),
  keys: z.object({ p256dh: z.string().regex(/^[A-Za-z0-9_-]{40,200}$/), auth: z.string().regex(/^[A-Za-z0-9_-]{10,100}$/) }),
});

/** Courier: this phone gets an alert for every new delivery / ready for pickup, even with the app closed. */
export async function saveCourierPush(input: unknown): Promise<{ ok: boolean }> {
  const ctx = await requirePermission("deliveries.own");
  const parsed = schema.safeParse(input);
  if (!parsed.success || !(await rateLimit(`push:courier:${ctx.userId}`, 20, 3600))) return { ok: false };
  const { error } = await (await createSupabaseServerClient()).rpc("claim_push_device", {
    p_endpoint: parsed.data.endpoint, p_p256dh: parsed.data.keys.p256dh, p_auth: parsed.data.keys.auth, p_locale: "en",
  });
  return { ok: !error };
}

export async function removeCourierPush(endpoint: unknown): Promise<{ ok: boolean }> {
  await requirePermission("deliveries.own");
  if (typeof endpoint !== "string" || endpoint.length > 1000) return { ok: false };
  await (await createSupabaseServerClient()).from("push_subscriptions").delete().eq("endpoint", endpoint);
  return { ok: true };
}

export async function courierPushOn(endpoint: unknown): Promise<boolean> {
  await requirePermission("deliveries.own");
  if (typeof endpoint !== "string") return false;
  const { count } = await (await createSupabaseServerClient()).from("push_subscriptions").select("id", { count: "exact", head: true }).eq("endpoint", endpoint);
  return (count ?? 0) > 0;
}
