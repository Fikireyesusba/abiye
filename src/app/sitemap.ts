import type { MetadataRoute } from "next";
import { getSupabasePublic } from "@/lib/supabase/public";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = process.env.APP_URL ?? "http://localhost:3000";
  const page = (p: string) => ({ url: `${base}${p}`, changeFrequency: "daily" as const });
  const statics = ["", "/shop", "/news", "/careers", "/about", "/contact", "/apply", "/privacy", "/terms"].map(page);
  try {
    const { data: depts } = await getSupabasePublic().from("departments").select("key").eq("is_visible", true).eq("sells_products", true).order("sort_order");
    statics.splice(2, 0, ...(depts ?? []).map((d) => page(`/${d.key}`)));
    const { data } = await getSupabasePublic().from("products").select("slug, updated_at").eq("status", "active").limit(5000);
    const { data: news } = await getSupabasePublic().from("news_posts").select("slug, updated_at").limit(1000);
    const { data: jobs } = await getSupabasePublic().from("job_posts").select("slug, updated_at").limit(500);
    return [...statics, ...(data ?? []).map((p) => ({ url: `${base}/products/${p.slug}`, lastModified: p.updated_at })),
      ...(news ?? []).map((n) => ({ url: `${base}/news/${n.slug}`, lastModified: n.updated_at })),
      ...(jobs ?? []).map((j) => ({ url: `${base}/careers/${j.slug}`, lastModified: j.updated_at }))];
  } catch {
    return statics;
  }
}
