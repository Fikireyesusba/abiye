"use server";
import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { getPublicSupabaseEnv } from "@/lib/supabase/public-env";
import { toAppError } from "@/lib/errors";
import { surfaceUrl } from "@/lib/security/hosts";
import { clientIpKey, rateLimitAll } from "@/lib/security/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** 0193: error keys are keys of the delete panel's texts; `blockers` = what must be finished first. */
export type DeleteAccountState = { error?: string; blockers?: string[] };

const BAN = "876000h"; // ~100 years

/**
 * The signed-in person deletes their own account (shop, Courier or Business app). Password asked again; the database
 * refuses while something is open. Personal details are removed; orders / wallet / earnings records stay without them.
 * The sign-in is deleted, or — when records must stay — gets a dead email address, a random password and is blocked.
 */
export async function deleteMyAccount(_prev: DeleteAccountState, fd: FormData): Promise<DeleteAccountState> {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) return { error: "signedOut" };
  if (fd.get("understand") !== "on") return { error: "understand" };
  const pw = String(fd.get("password") ?? "");
  if (!pw || pw.length > 200) return { error: "password" };
  if (!(await rateLimitAll([[`self-delete:user:${user.id}`, 5, 3600], [`self-delete:ip:${await clientIpKey()}`, 20, 3600]]))) return { error: "rateLimited" };

  // The password again, without touching this browser's session.
  const { url, publishableKey } = getPublicSupabaseEnv();
  const probe = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data: checked, error: pwError } = await probe.auth.signInWithPassword({ email: user.email, password: pw });
  if (pwError || checked.user?.id !== user.id) return { error: "password" };
  await probe.auth.signOut({ scope: "local" });

  const admin = getSupabaseAdmin(); // secret key: only after the session, the password and the rate limits above
  const { data, error } = await admin.rpc("account_self_delete", { p_user_id: user.id });
  if (error) {
    const e = toAppError(error);
    if (e.code === "account_delete_blocked") {
      // The database names what is still open (e.g. "open_orders,wallet_balance").
      const blockers = String(error.details ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      return { error: "blocked", blockers };
    }
    console.error("[self-delete] failed:", error.code);
    return { error: "failed" };
  }
  const r = (data ?? {}) as { files?: string[]; photo?: string | null; records_kept?: boolean };
  // Photos: identity checks (private) and the profile photo.
  if (r.files?.length) await admin.storage.from("identity-checks").remove(r.files).then(() => undefined, () => undefined);
  if (r.photo) await admin.storage.from("profile-photos").remove([r.photo]).then(() => undefined, () => undefined);

  // Signed out everywhere first, then the sign-in itself.
  await supabase.auth.signOut({ scope: "global" }).catch(() => undefined);
  let removed = false;
  if (!r.records_kept) {
    const { error: delError } = await admin.auth.admin.deleteUser(user.id);
    removed = !delError;
  }
  if (!removed) {
    const { error: scrubError } = await admin.auth.admin.updateUserById(user.id, {
      email: `deleted-${user.id}@deleted.abiye.invalid`, email_confirm: true,
      password: randomBytes(32).toString("base64url"), user_metadata: {}, ban_duration: BAN,
    });
    if (scrubError) console.error("[self-delete] sign-in not cleared:", scrubError.code ?? scrubError.status);
  }
  redirect(`${surfaceUrl("customer") ?? ""}/delete-account?done=1`);
}
