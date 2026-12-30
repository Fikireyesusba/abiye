import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/guards";
import { surfaceUrl } from "@/lib/security/hosts";

/** Careers moved to the HR portal: old links and bookmarks open it there (careers.manage). */
export default async function CareersMovedPage({ searchParams }: PageProps<"/admin/careers">) {
  await requirePermission("careers.manage");
  const tab = (await searchParams).tab;
  const q = typeof tab === "string" && /^(list|new|page)$/.test(tab) ? `?tab=${tab}` : "";
  redirect(`${surfaceUrl("hr") ?? ""}/hr/careers${q}`);
}
