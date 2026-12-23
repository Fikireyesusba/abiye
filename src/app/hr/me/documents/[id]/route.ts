import { NextResponse, type NextRequest } from "next/server";
import { getAdminContext } from "@/lib/auth/guards";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One of my documents: the database confirms it is mine (my_document_path), then a 2-minute download link. */
export async function GET(_req: NextRequest, { params }: RouteContext<"/hr/me/documents/[id]">) {
  const { id } = await params;
  const ctx = await getAdminContext();
  if (!ctx || ctx.locked || !GUID.test(id)) return new NextResponse("Not found", { status: 404 });
  if (!(await rateLimitAll([[`hr:mydoc:${ctx.userId}`, 60, 900]]))) return new NextResponse("Too many requests", { status: 429 });
  const supabase = await createSupabaseServerClient();
  const { data: path, error } = await supabase.rpc("my_document_path", { p_id: id });
  if (error || !path) return new NextResponse("Not found", { status: 404 });
  const { data } = await getSupabaseAdmin().storage.from("staff-documents").createSignedUrl(path, 120);
  if (!data?.signedUrl) return new NextResponse("Not found", { status: 404 });
  return NextResponse.redirect(data.signedUrl, { headers: { "Cache-Control": "no-store" } });
}
