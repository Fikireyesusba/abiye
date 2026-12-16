"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fail, formObject, ok, type ActionResult } from "@/lib/admin/result";
import { requirePermission } from "@/lib/auth/guards";
import { rateLimit } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { TERMS_APPS } from "./terms";

/** Accept the current terms of an app (signed-in person; the database checks the version). */
export async function acceptTerms(app: string, version: number): Promise<{ ok: boolean }> {
  const v = z.object({ app: z.enum(TERMS_APPS), version: z.number().int().positive() }).safeParse({ app, version });
  if (!v.success) return { ok: false };
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !(await rateLimit(`terms-accept:${user.id}`, 20, 3600))) return { ok: false };
  const { error } = await supabase.rpc("accept_terms", { p_app: v.data.app, p_version: v.data.version });
  if (error) return { ok: false };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Super Admin: publish a new version (everyone accepts again) or correct the current one. */
export async function publishTerms(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requirePermission("settings.manage");
  if (ctx.role !== "super_admin") return fail("Only the Super Admin manages the terms.");
  const v = z.object({
    app: z.enum(TERMS_APPS),
    title_en: z.string().trim().max(160),
    title_am: z.string().trim().max(160),
    body_en: z.string().trim().min(20, "Write the English text (at least 20 characters).").max(100000),
    body_am: z.string().trim().max(100000),
    new_version: z.literal("on").optional(),
  }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the terms.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("admin_publish_terms", {
    p_app: v.data.app, p_title_en: v.data.title_en, p_title_am: v.data.title_am, p_body_en: v.data.body_en, p_body_am: v.data.body_am,
    p_new_version: v.data.new_version === "on",
  });
  if (error) return fail("Could not save the terms.");
  revalidatePath("/admin/terms");
  revalidatePath("/", "layout");
  return ok(v.data.new_version === "on" ? `Version ${data} published — everyone accepts it the next time they open the app.` : `Version ${data} corrected (no new acceptance asked).`);
}
