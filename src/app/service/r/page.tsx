import { notFound, redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Top search box: a code (INC-…, REQ-…, CHG-…) or an old number opens the record; anything else searches requests. */
export default async function FindRecord({ searchParams }: PageProps<"/service/r">) {
  await requireAdmin();
  const q = String((await searchParams).q ?? "").trim().slice(0, 60);
  if (!q) redirect("/service");
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("service_find", { p_number: q });
  const hit = data as { source?: string; id?: string } | null;
  if (hit?.id) redirect(hit.source === "internal" ? `/service/internal/${hit.id}` : `/service/customer/${hit.id}`);
  if (/^(INC|REQ|CHG|IT|T)-?\d+$/i.test(q)) notFound();
  redirect(`/service/customer?q=${encodeURIComponent(q)}`);
}
