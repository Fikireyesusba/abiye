import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { ACTIVE_COOKIE, SESSION_COOKIE } from "@/lib/security/idle";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

/**
 * Open tabs ask every few seconds: is my sign-in still the open one? One sign-in per account —
 * when the account signed in on another device / browser, this browser's sign-in is forgotten here
 * and the tab goes to the sign-in page. Only answers about the caller's own session.
 */
export async function GET() {
  const supabase = await createSupabaseServerClient();
  // The stored sign-in, not re-verified: an ended one may fail verification — that is what we look for.
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return NextResponse.json({ current: true, signedIn: false }, { headers });
  const { data, error } = await supabase.rpc("session_is_current");
  if (error || data !== false) return NextResponse.json({ current: true, signedIn: true }, { headers });
  // Ended by a newer sign-in (duty is kept: the same person signed in elsewhere).
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  const jar = await cookies();
  jar.delete(ACTIVE_COOKIE);
  jar.delete(SESSION_COOKIE);
  return NextResponse.json({ current: false, signedIn: false }, { headers });
}
