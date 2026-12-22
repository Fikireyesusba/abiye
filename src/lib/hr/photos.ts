import "server-only";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

/** Short signed links (1 hour) for employee photos. Call only after the page's hr.manage check. */
export async function photoUrls(paths: (string | null | undefined)[]): Promise<Map<string, string>> {
  const list = [...new Set(paths.filter((p): p is string => !!p))];
  const map = new Map<string, string>();
  if (!list.length) return map;
  const { data, error } = await getSupabaseAdmin().storage.from("employee-photos").createSignedUrls(list, 3600);
  if (error) console.error("[hr] photo links failed:", error.message);
  for (const r of data ?? []) if (r.path && r.signedUrl) map.set(r.path, r.signedUrl);
  return map;
}
