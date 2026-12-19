"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fail, ok, type ActionResult } from "@/lib/admin/result";
import { requireEdit } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { FIKIR_APPS } from "./engine";
import { rebuildKbIndex } from "./load";

/**
 * Admin → Knowledge base & Fiki. Each action checks its permission (articles: kb.manage, settings: fikir.settings,
 * synonyms / intents: fikir.rules), then writes as the signed-in admin (row level security checks it again). Texts are stored as plain text and shown as plain text.
 */

const PATH = "/admin/knowledge-base";
const raw = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;
const list = (s: string | undefined, max: number) =>
  [...new Set((s ?? "").split(/[,\n]/).map((x) => x.trim().replace(/\s+/g, " ")).filter(Boolean))].slice(0, max);
const firstIssue = (e: z.ZodError, fallback: string) => e.issues[0]?.message ?? fallback;
const appField = z.enum(FIKIR_APPS);
function refresh() {
  revalidatePath(PATH);
  revalidatePath("/kb", "layout");
  revalidatePath("/courier/kb", "layout");
  revalidatePath("/business/kb", "layout");
}

const ARTICLE = z.object({
  id: z.string().uuid().optional().or(z.literal("")),
  app: appField,
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,79}$/, "Address: 2–80 small letters, digits and dashes (e.g. how-to-pay)."),
  category: z.string().trim().min(2, "Choose a category.").max(60),
  title_en: z.string().trim().min(3, "Title (English): at least 3 characters.").max(160),
  title_am: z.string().trim().max(160),
  summary_en: z.string().trim().max(400),
  summary_am: z.string().trim().max(400),
  body_en: z.string().trim().min(10, "Text (English): at least 10 characters.").max(20000),
  body_am: z.string().trim().max(20000),
  tags: z.string().max(2000).optional(),
  status: z.enum(["draft", "published", "archived"]),
  sort_order: z.coerce.number().int().min(0).max(10000),
});

export async function saveKbArticle(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("kb.manage");
  const v = ARTICLE.safeParse(raw(fd));
  if (!v.success) return fail(firstIssue(v.error, "Check the article."));
  const { id, tags, ...rest } = v.data;
  const row = { ...rest, tags: list(tags, 30).map((t) => t.slice(0, 40)), updated_by: ctx.userId };
  const db = await createSupabaseServerClient();
  const { error } = id ? await db.from("kb_articles").update(row).eq("id", id) : await db.from("kb_articles").insert(row);
  if (error) return fail(error.code === "23505" ? "This app already has an article with that address." : error.code === "23503" ? "Choose a category from the list." : "Could not save the article.");
  refresh();
  return ok(rest.status === "published" ? "Article saved — live in the knowledge base and Fiki now." : rest.status === "draft" ? "Draft saved — not visible to anyone yet." : "Archived — hidden from the knowledge base and Fiki.");
}

export async function deleteKbArticle(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("kb.manage");
  const id = z.string().uuid().safeParse(fd.get("id"));
  if (!id.success) return fail("Unknown article.");
  const { error } = await (await createSupabaseServerClient()).from("kb_articles").delete().eq("id", id.data);
  if (error) return fail("Could not delete the article.");
  refresh();
  return ok("Article deleted.");
}

const CATEGORY = z.object({
  id: z.string().uuid().optional().or(z.literal("")),
  app: appField,
  name_en: z.string().trim().transform((s) => s.replace(/\s+/g, " ")).pipe(z.string().min(2, "Name (English): 2–60 characters.").max(60, "Name (English): 2–60 characters.")),
  name_am: z.string().trim().max(60, "Name (Amharic): at most 60 characters."),
  sort_order: z.coerce.number().int().min(0).max(10000),
});

/** Add or rename a knowledge base category (renaming moves its articles with it). */
export async function saveKbCategory(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("kb.manage");
  const v = CATEGORY.safeParse(raw(fd));
  if (!v.success) return fail(firstIssue(v.error, "Check the category."));
  const { id, ...row } = v.data;
  const db = await createSupabaseServerClient();
  if (id) {
    const { data: old } = await db.from("kb_categories").select("name_en").eq("id", id).maybeSingle();
    if (old?.name_en === "General" && row.name_en !== "General") return fail("General keeps its English name (you can change the Amharic name and the order).");
  }
  const { error } = id ? await db.from("kb_categories").update(row).eq("id", id) : await db.from("kb_categories").insert(row);
  if (error) return fail(error.code === "23505" ? "This app already has a category with that name." : "Could not save the category.");
  refresh();
  return ok(id ? "Category saved — its articles moved with it." : "Category added — choose it when you write an article.");
}

/** Delete an empty category (one that still has articles is refused by the database). */
export async function deleteKbCategory(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("kb.manage");
  const id = z.string().uuid().safeParse(fd.get("id"));
  if (!id.success) return fail("Unknown category.");
  const db = await createSupabaseServerClient();
  const { data: cat } = await db.from("kb_categories").select("name_en").eq("id", id.data).maybeSingle();
  if (!cat) return fail("Unknown category.");
  if (cat.name_en === "General") return fail("General is kept: articles without a category go there.");
  const { error } = await db.from("kb_categories").delete().eq("id", id.data);
  if (error) return fail(error.code === "23503" ? "Move its articles to another category first." : "Could not delete the category.");
  refresh();
  return ok("Category deleted.");
}

const L = z.string().trim().max(400);
const SETTINGS = z.object({
  enabled: z.boolean(),
  name: z.string().trim().min(1, "Write a name.").max(40),
  avatar: z.string().trim().min(1, "Choose an avatar (an emoji or up to 4 letters).").max(8),
  welcome_en: z.string().trim().min(1, "Write a welcome message.").max(600),
  welcome_am: z.string().trim().max(600),
  min_score: z.coerce.number().min(0.05).max(1),
  related_score: z.coerce.number().min(0.01).max(1),
  clarify_gap: z.coerce.number().min(0).max(0.5),
  daily_limit: z.coerce.number().int().min(5).max(1000),
  retention_days: z.coerce.number().int().min(7).max(730),
}).refine((s) => s.related_score <= s.min_score, { message: "“Show as related from” must not be higher than “Answer from”." });
const TEMPLATE_KEYS = ["answer", "clarify", "no_answer", "related", "greeting", "thanks", "ticket_offer"] as const;

export async function saveFikirSettings(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("fikir.settings");
  const r = raw(fd);
  const v = SETTINGS.safeParse({ ...r, enabled: r.enabled === "on" });
  if (!v.success) return fail(firstIssue(v.error, "Check the settings."));
  const suggestions: Record<string, { en: string; am: string }[]> = {};
  for (const app of FIKIR_APPS) {
    const en = (r[`sugg_${app}_en`] ?? "").split("\n"), am = (r[`sugg_${app}_am`] ?? "").split("\n");
    suggestions[app] = en.map((e, i) => ({ en: e.trim().slice(0, 120), am: (am[i] ?? "").trim().slice(0, 120) })).filter((x) => x.en).slice(0, 8);
  }
  const templates: Record<string, { en: string; am: string }> = {};
  for (const k of TEMPLATE_KEYS) {
    const en = L.safeParse(r[`tpl_${k}_en`] ?? ""), am = L.safeParse(r[`tpl_${k}_am`] ?? "");
    if (!en.success || !am.success) return fail("Templates: at most 400 characters each.");
    if (en.data) templates[k] = { en: en.data, am: am.data };
  }
  const { error } = await (await createSupabaseServerClient()).from("fikir_settings")
    .update({ ...v.data, suggestions, templates }).eq("id", true);
  if (error) return fail("Could not save the Fiki settings.");
  revalidatePath("/", "layout");
  return ok(v.data.enabled ? "Fiki settings saved." : "Saved — Fiki is switched off in all apps.");
}

const RULE_APP = z.enum(["all", ...FIKIR_APPS]);
export async function saveFikirSynonym(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("fikir.rules");
  const r = raw(fd);
  const v = z.object({ id: z.string().uuid().optional().or(z.literal("")), app: RULE_APP, term: z.string().trim().toLowerCase().min(2, "Write the word.").max(60) }).safeParse(r);
  if (!v.success) return fail(firstIssue(v.error, "Check the synonym."));
  const synonyms = list(r.synonyms, 30).map((s) => s.toLowerCase().slice(0, 60)).filter((s) => s !== v.data.term);
  if (!synonyms.length) return fail("Write at least one word with the same meaning.");
  const row = { app: v.data.app === "all" ? null : v.data.app, term: v.data.term, synonyms };
  const db = await createSupabaseServerClient();
  const { error } = v.data.id ? await db.from("fikir_synonyms").update(row).eq("id", v.data.id) : await db.from("fikir_synonyms").insert(row);
  if (error) return fail(error.code === "23505" ? "This word already has synonyms — change that line instead." : "Could not save the synonyms.");
  revalidatePath(PATH);
  return ok("Synonyms saved.");
}

export async function saveFikirIntent(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("fikir.rules");
  const r = raw(fd);
  const v = z.object({
    id: z.string().uuid().optional().or(z.literal("")),
    app: appField,
    name: z.string().trim().min(2, "Write a name.").max(80),
    article_id: z.string().uuid().optional().or(z.literal("")),
    reply_en: z.string().trim().max(1000),
    reply_am: z.string().trim().max(1000),
  }).safeParse(r);
  if (!v.success) return fail(firstIssue(v.error, "Check the intent."));
  const phrases = list(r.phrases, 40).map((p) => p.slice(0, 120));
  if (!phrases.length) return fail("Write at least one question people ask.");
  if (!v.data.article_id && !v.data.reply_en) return fail("Choose an article or write a reply.");
  const row = { app: v.data.app, name: v.data.name, phrases, article_id: v.data.article_id || null, reply_en: v.data.reply_en, reply_am: v.data.reply_am, is_active: r.is_active === "on" };
  const db = await createSupabaseServerClient();
  const { error } = v.data.id ? await db.from("fikir_intents").update(row).eq("id", v.data.id) : await db.from("fikir_intents").insert(row);
  if (error) return fail(error.code === "23505" ? "This app already has an intent with that name." : "Could not save the intent.");
  revalidatePath(PATH);
  return ok("Intent saved.");
}

export async function deleteFikirRule(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("fikir.rules");
  const v = z.object({ kind: z.enum(["synonym", "intent"]), id: z.string().uuid() }).safeParse(raw(fd));
  if (!v.success) return fail("Unknown line.");
  const { error } = await (await createSupabaseServerClient()).from(v.data.kind === "synonym" ? "fikir_synonyms" : "fikir_intents").delete().eq("id", v.data.id);
  if (error) return fail("Could not delete.");
  revalidatePath(PATH);
  return ok("Deleted.");
}

/** Articles are picked up automatically; this forces a fresh search index on this server now. */
export async function rebuildFikirIndex(): Promise<ActionResult> {
  await requireEdit("kb.manage", "fikir.settings", "fikir.rules");
  const sizes = await Promise.all(FIKIR_APPS.map(async (a) => `${a} ${(await rebuildKbIndex(a)).articleCount}`));
  return ok(`Search index rebuilt (${sizes.join(", ")} articles).`);
}
