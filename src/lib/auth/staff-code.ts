import "server-only";
import { readChallenge, sendCode, type SendResult } from "@/lib/sms/service";
import type { createSupabaseServerClient } from "@/lib/supabase/server";
import { sessionIds } from "./app-second-step";

type Client = Awaited<ReturnType<typeof createSupabaseServerClient>>;

/**
 * Office staff sign-in (0186): work email + password, then a 6-digit code sent to the work email (the sign-in email,
 * 0184), then the authenticator code. Same for the admin, HR and Service portals.
 */

/** The code waiting in this browser for this person, if any. */
export async function waitingStaffCode(userId: string) {
  const ch = await readChallenge();
  return ch && ch.purpose === "staff" && ch.userId === userId ? ch : null;
}

/** Send the code to the signed-in person's own sign-in email (taken from their session, never from the browser). */
export async function sendStaffCode(supabase: Client): Promise<SendResult | null> {
  const ids = await sessionIds(supabase);
  if (!ids?.email) return null;
  return sendCode({ channel: "email", target: ids.email, purpose: "staff", userId: ids.userId });
}

/** Right after a right password: send the code unless one sent a moment ago is still waiting (failures: the page offers "Send a code"). */
export async function startStaffEmailStep(supabase: Client): Promise<void> {
  const ids = await sessionIds(supabase);
  if (!ids) return;
  const { data } = await supabase.rpc("my_staff_status");
  if ((data as { email_code?: boolean } | null)?.email_code !== false) return; // done already, or a database without 0186
  if (await waitingStaffCode(ids.userId)) return;
  await sendStaffCode(supabase);
}
