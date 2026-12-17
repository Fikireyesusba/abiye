"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { dbError, fail, formObject, ok, type ActionResult } from "@/lib/admin/result";
import { requirePermission } from "@/lib/auth/guards";
import { rateLimit } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ONLINE_PROVIDERS, ONLINE_PROVIDER_IDS } from "@/lib/payments/online/providers";
import { providerReady } from "@/lib/payments/online/registry";

/** Super Admin: switch online payment on/off and choose the provider (the database checks the role again). */
export async function adminSetOnlinePayment(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requirePermission("settings.manage");
  if (ctx.role !== "super_admin") return fail("Only the Super Admin switches online payment.");
  if (!(await rateLimit(`online-pay-setting:${ctx.userId}`, 20, 3600))) return fail("Too many changes. Please wait a while.");
  const v = z.object({
    enabled: z.enum(["on", "off"]),
    provider: z.enum(["none", ...ONLINE_PROVIDER_IDS]),
    test_mode: z.enum(["test", "live"]),
  }).safeParse(formObject(fd));
  if (!v.success) return fail("Check the settings.");
  const on = v.data.enabled === "on";
  if (on) {
    if (v.data.provider === "none") return fail("Choose a payment provider first.");
    const info = ONLINE_PROVIDERS[v.data.provider];
    if (!info.connected) return fail(`${info.label} is not connected yet — a developer must add its code first (see docs/ONLINE_PAYMENT.md).`);
    if (!providerReady(v.data.provider)) return fail(`${info.label}: some keys are missing in Vercel (see the list below).`);
  }
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_online_payment", {
    p_enabled: on, p_provider: v.data.provider, p_test_mode: v.data.test_mode === "test",
  });
  if (error) return dbError(error);
  revalidatePath("/admin/online-payment");
  revalidatePath("/order-success/[orderId]", "page");
  return ok(on ? `Online payment is ON (${ONLINE_PROVIDERS[v.data.provider as keyof typeof ONLINE_PROVIDERS].label}, ${v.data.test_mode} mode).` : "Online payment is OFF. Customers pay by bank transfer.");
}
