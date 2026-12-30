import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { markEmailVerified } from "@/lib/account/email-check";
import { endOtherSessions } from "@/lib/security/single-session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const TYPES: EmailOtpType[] = ["email", "signup", "recovery", "invite", "email_change"];
// Invited users have no password yet; like a reset, they choose one first.
const SET_PASSWORD: EmailOtpType[] = ["recovery", "invite"];

/**
 * Email links (confirm sign-up, reset password, invitation) land here. token_hash links
 * work on any device; the session cookie is set by verifyOtp.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const fail = NextResponse.redirect(new URL("/account/login?error=link", request.url));

  if (!tokenHash || !type || !TYPES.includes(type) || !/^[A-Za-z0-9_-]{8,200}$/.test(tokenHash)) return fail;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
  if (error) return fail;
  // 0192: the link was opened from the inbox, so the account owns this address (invite, reset, sign-up, email change).
  const { data: { user } } = await supabase.auth.getUser();
  if (user?.email) await markEmailVerified(user.id, user.email);
  await endOtherSessions(supabase, { customer: true });
  // Activation emails (accounts made by staff) say which app the password is for: the password page sends them there.
  const app = url.searchParams.get("app");
  const activate = app && ["customer", "courier", "business", "staff"].includes(app) ? `?activate=${app}` : "";
  if (SET_PASSWORD.includes(type)) return NextResponse.redirect(new URL(`/account/reset-password${activate}`, request.url));
  // Signed in by the link: always the main page.
  return NextResponse.redirect(new URL("/?welcome=1", request.url));
}
