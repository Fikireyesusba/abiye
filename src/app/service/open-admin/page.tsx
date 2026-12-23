import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/guards";
import { homeSurfaceForRole, surfaceUrl } from "@/lib/security/hosts";

/** A link to an admin page from the service portal's own address: open it on the person's admin address. */
export default async function OpenAdmin({ searchParams }: PageProps<"/service/open-admin">) {
  const ctx = await requireAdmin();
  const raw = String((await searchParams).to ?? "/admin");
  const to = /^\/admin(\/[A-Za-z0-9_\-/.]*)?(\?[A-Za-z0-9_\-=&%.+]*)?$/.test(raw) && !raw.includes("//") ? raw : "/admin";
  const base = surfaceUrl(homeSurfaceForRole(ctx.role ?? ""));
  redirect(base ? `${base}${to}` : to);
}
