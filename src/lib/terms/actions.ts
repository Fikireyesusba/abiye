"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fail, ok, type ActionResult } from "@/lib/admin/result";
import { requireEdit } from "@/lib/auth/guards";
import { rateLimit } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { TERMS_APPS } from "./terms";

/** The form as typed: an empty Amharic text stays empty (the app then shows the English text and says so). */
function rawForm(fd: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string") out[k] = v;
  return out;
}

/** Accept the current terms of an app and, when asked, the privacy policy (signed-in person; the database checks the version). */
export async function acceptTerms(app: string, version: number, privacy = false): Promise<{ ok: boolean }> {
  const v = z.object({ app: z.enum(TERMS_APPS), version: z.number().int().positive() }).safeParse({ app, version });
  if (!v.success) return { ok: false };
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !(await rateLimit(`terms-accept:${user.id}`, 20, 3600))) return { ok: false };
  const { error } = await supabase.rpc("accept_terms", { p_app: v.data.app, p_version: v.data.version });
  if (error) return { ok: false };
  if (privacy === true) {
    const { error: privacyError } = await supabase.rpc("accept_privacy");
    if (privacyError) return { ok: false };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Super Admin: every change is published as a new version — everyone must accept it again before using the app. */
export async function publishTerms(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("settings.manage");
  if (ctx.role !== "super_admin") return fail("Only the Super Admin manages the terms.");
  const v = z.object({
    app: z.enum(TERMS_APPS),
    title_en: z.string().trim().max(160),
    title_am: z.string().trim().max(160),
    body_en: z.string().trim().min(20, "Write the English text (at least 20 characters).").max(100000),
    body_am: z.string().trim().max(100000),
  }).safeParse(rawForm(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the terms.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("admin_publish_terms", {
    p_app: v.data.app, p_title_en: v.data.title_en, p_title_am: v.data.title_am, p_body_en: v.data.body_en, p_body_am: v.data.body_am,
    p_new_version: true,
  });
  if (error) return fail("Could not save the terms.");
  revalidatePath("/admin/terms");
  revalidatePath("/", "layout");
  return ok(`Version ${data} published — everyone must accept it before they continue using the app.`);
}

/**
 * Super Admin terms editor: `intent` = "draft" (save the next version as a draft — nobody is asked anything),
 * "publish" (publish what is in the form; from the read-only view, publish the saved draft) or "discard" (throw the draft away).
 */
export async function termsEditor(prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("settings.manage");
  if (ctx.role !== "super_admin") return fail("Only the Super Admin manages the terms.");
  const intent = z.enum(["draft", "publish", "discard"]).safeParse(fd.get("intent") ?? "draft");
  const app = z.enum(TERMS_APPS).safeParse(fd.get("app"));
  if (!intent.success || !app.success) return fail("Check the terms.");
  const supabase = await createSupabaseServerClient();

  if (intent.data === "discard") {
    const { error } = await supabase.rpc("admin_discard_terms_draft", { p_app: app.data });
    if (error) return fail("Could not discard the draft.");
    revalidatePath("/admin/terms");
    return ok("Draft discarded — the published version is unchanged.");
  }

  if (intent.data === "publish" && !fd.has("body_en")) {
    // Read-only view: publish the saved draft.
    const { data } = await supabase.rpc("admin_terms_draft", { p_app: app.data });
    const d = data?.[0];
    if (!d) return fail("There is no saved draft to publish.");
    const draft = new FormData();
    draft.set("app", app.data);
    for (const k of ["title_en", "title_am", "body_en", "body_am"] as const) draft.set(k, d[k] ?? "");
    return publishTerms(prev, draft);
  }
  if (intent.data === "publish") return publishTerms(prev, fd);

  const v = z.object({
    title_en: z.string().trim().max(160),
    title_am: z.string().trim().max(160),
    body_en: z.string().trim().min(1, "Write some text before saving the draft.").max(100000),
    body_am: z.string().trim().max(100000),
  }).safeParse(rawForm(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the terms.");
  const { error } = await supabase.rpc("admin_save_terms_draft", {
    p_app: app.data, p_title_en: v.data.title_en, p_title_am: v.data.title_am, p_body_en: v.data.body_en, p_body_am: v.data.body_am,
  });
  if (error) return fail("Could not save the draft.");
  revalidatePath("/admin/terms");
  return ok("Draft saved — not published yet. Press Publish when it is ready.");
}
