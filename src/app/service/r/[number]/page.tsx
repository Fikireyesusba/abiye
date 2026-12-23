import { notFound, redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** /service/r/INC-001234 → the record (links in messages and chats). */
export default async function RecordByNumber({ params }: PageProps<"/service/r/[number]">) {
  await requireAdmin();
  const n = decodeURIComponent((await params).number).slice(0, 30);
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("service_find", { p_number: n });
  const hit = data as { source?: string; id?: string } | null;
  if (!hit?.id) notFound();
  redirect(hit.source === "internal" ? `/service/internal/${hit.id}` : `/service/customer/${hit.id}`);
}
