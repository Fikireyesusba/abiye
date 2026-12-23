import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import manifest from "@/content/admin-help/manifest.json";
import { ADMIN_ROUTES, SERVICE_ROUTES, SUPER_ADMIN_ONLY, type AdminContext, type Permission } from "@/lib/auth/permissions";
import type { HelpArticleMeta } from "./types";

export const HELP_ARTICLES = manifest as HelpArticleMeta[];
export const HELP_DIR = path.join(process.cwd(), "src/content/admin-help");
const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;

/** Can this staff member read the article? Same rule as the menu: the section's permission (Super Admin-only sections too). */
export function canRead(ctx: Pick<AdminContext, "permissions" | "role">, a: HelpArticleMeta): boolean {
  if (a.route) {
    const r = [...ADMIN_ROUTES, ...SERVICE_ROUTES].find((x) => x.href === a.route);
    if (!r) return false;
    return r.anyOf.some((p) => ctx.permissions.has(p)) && (!SUPER_ADMIN_ONLY.includes(r.href) || ctx.role === "super_admin");
  }
  return !a.anyOf?.length || a.anyOf.some((p) => ctx.permissions.has(p as Permission));
}

export const visibleArticles = (ctx: Pick<AdminContext, "permissions" | "role">) => HELP_ARTICLES.filter((a) => canRead(ctx, a));

export function findArticle(slug: string): HelpArticleMeta | null {
  return SLUG.test(slug) ? HELP_ARTICLES.find((a) => a.slug === slug) ?? null : null;
}

/** The article text (Markdown-like; rendered by HelpBody as plain React, never HTML). */
export async function articleBody(slug: string): Promise<string> {
  if (!SLUG.test(slug)) return "";
  return readFile(path.join(HELP_DIR, "articles", `${slug}.md`), "utf8").catch(() => "");
}

/** Address → article for the Help button: the longest matching section address. */
export function helpRoutes(ctx: Pick<AdminContext, "permissions" | "role">): [string, string][] {
  return visibleArticles(ctx).flatMap((a) => [...(a.route ? [a.route] : []), ...(a.also ?? [])].map((r) => [r, a.slug] as [string, string]))
    .sort((x, y) => y[0].length - x[0].length);
}
