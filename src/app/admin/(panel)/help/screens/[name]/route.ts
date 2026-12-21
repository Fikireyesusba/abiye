import { readFile } from "node:fs/promises";
import path from "node:path";
import { requireAdmin } from "@/lib/auth/guards";
import { HELP_ARTICLES, HELP_DIR, canRead } from "@/lib/admin/help/articles";

/** Screenshots of the admin help: staff only, and only for articles this person may read. */
export async function GET(_req: Request, { params }: RouteContext<"/admin/help/screens/[name]">) {
  const ctx = await requireAdmin();
  const { name } = await params;
  const owner = /^[a-z0-9-]{1,80}$/.test(name) ? HELP_ARTICLES.find((a) => a.shots.some((s) => s.name === name)) : undefined;
  if (!owner || !canRead(ctx, owner)) return new Response("Not found", { status: 404 });
  const file = await readFile(path.join(HELP_DIR, "screens", `${name}.jpg`)).catch(() => null);
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(file), {
    headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff" },
  });
}
