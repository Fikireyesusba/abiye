"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { dbError, fail, formObject, ok, type ActionResult } from "@/lib/admin/result";
import { requirePermission } from "@/lib/auth/guards";
import { rateLimit } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { normalizeEthiopianPhone } from "@/lib/validation/phone";
import { SMS_PROVIDERS, SMS_PROVIDER_IDS } from "@/lib/sms/providers";
import { smsProviderReady } from "@/lib/sms/registry";

/** Super Admin: SMS code verification for phone accounts (the database checks the role again). */
export async function adminSetSmsSettings(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requirePermission("settings.manage");
  if (ctx.role !== "super_admin") return fail("Only the Super Admin changes SMS verification.");
  if (!(await rateLimit(`sms-setting:${ctx.userId}`, 20, 3600))) return fail("Too many changes. Please wait a while.");
  const v = z.object({
    enabled: z.enum(["on", "off"]),
    provider: z.enum(["none", ...SMS_PROVIDER_IDS]),
    test_mode: z.enum(["test", "live"]),
    signin_mode: z.enum(["every", "new_device"]),
    on_signup: z.enum(["yes", "no"]),
    auto_approve: z.enum(["yes", "no"]),
    daily_limit: z.coerce.number().int().min(10, "Daily limit: at least 10.").max(100000),
    test_phones: z.string().max(1000).default(""),
  }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the settings.");
  const typed = v.data.test_phones.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
  const phones: string[] = [];
  for (const p of typed) {
    const n = normalizeEthiopianPhone(p);
    if (!n) return fail(`Not an Ethiopian mobile number: ${p.slice(0, 30)}`);
    if (!phones.includes(n)) phones.push(n);
  }
  if (phones.length > 20) return fail("At most 20 tester numbers.");
  const on = v.data.enabled === "on";
  if (on) {
    if (v.data.provider === "none") return fail("Choose an SMS company first.");
    const info = SMS_PROVIDERS[v.data.provider];
    if (!smsProviderReady(v.data.provider)) {
      return fail(info.connected ? `${info.label}: some keys are missing in Vercel (see the list below).` : `${info.label} is not connected yet — a developer must add its code first (see docs/SMS_VERIFICATION.md).`);
    }
    if (v.data.test_mode === "test" && phones.length === 0) return fail("Test mode: add at least one tester number (only testers get codes).");
  }
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_sms_settings", {
    p_enabled: on, p_provider: v.data.provider, p_test_mode: v.data.test_mode === "test", p_test_phones: phones,
    p_signin_mode: v.data.signin_mode, p_on_signup: v.data.on_signup === "yes", p_auto_approve: v.data.auto_approve === "yes", p_daily_limit: v.data.daily_limit,
  });
  if (error) return dbError(error);
  revalidatePath("/admin/sms-verification");
  return ok(on ? `SMS verification is ON (${v.data.test_mode === "test" ? `test mode: ${phones.length} tester number(s)` : "every phone account"}).` : "SMS verification is OFF. Phone accounts sign in with phone + password, as before.");
}
