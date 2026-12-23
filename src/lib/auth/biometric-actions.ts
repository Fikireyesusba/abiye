"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { clientIpKey, rateLimitAll } from "@/lib/security/rate-limit";
import { recordSecurityEvent } from "@/lib/security/events";
import { endOtherSessions } from "@/lib/security/single-session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getMfaState } from "./mfa";
import { safeAdminRedirect } from "./safe-redirect";

/**
 * Fingerprint / face sign-in for the Courier and Business apps. The phone's own lock (fingerprint, face or phone PIN)
 * is a Supabase WebAuthn factor: password first, then the fingerprint instead of the 6-digit authenticator code. The
 * check itself runs between the phone and Supabase (the browser client); these actions only finish or tidy up.
 */

async function email(): Promise<string | null> {
  const { data } = await (await createSupabaseServerClient()).auth.getClaims();
  return typeof data?.claims?.email === "string" ? data.claims.email : null;
}

/** After the fingerprint was accepted (the session is now aal2): the same steps as after a right 6-digit code. */
export async function finishBiometricSignIn(next: string): Promise<{ error?: string }> {
  const state = await getMfaState();
  if (!state.userId) redirect("/admin/login");
  if (!state.staff || !state.verified || state.biometricIds.length === 0) return { error: "Use the 6-digit code instead." };
  if (!(await rateLimitAll([[`bio-finish:user:${state.userId}`, 20, 900]]))) return { error: "Too many attempts. Please wait 15 minutes and try again." };
  const supabase = await createSupabaseServerClient();
  await recordSecurityEvent("admin_login_success", { userId: state.userId, email: await email(), metadata: { method: "biometric" } });
  await endOtherSessions(supabase); // only after the second step, as with the code
  redirect(safeAdminRedirect(next));
}

/** A fingerprint that was refused by Supabase (not a cancelled prompt): counted like a wrong code. */
export async function biometricFailed(): Promise<void> {
  const state = await getMfaState();
  if (!state.userId) return;
  const ip = await clientIpKey();
  if (!(await rateLimitAll([[`mfa:user:${state.userId}`, 6, 900], [`mfa:ip:${ip}`, 30, 900]]))) return;
  await recordSecurityEvent("admin_mfa_failed", { userId: state.userId, email: await email(), metadata: { method: "biometric" } });
}

/** Turned on in Settings (the key was saved by the browser): kept in the security log. */
export async function biometricAdded(): Promise<void> {
  const state = await getMfaState();
  if (!state.userId || !state.verified || state.biometricIds.length === 0) return;
  await recordSecurityEvent("admin_login_success", { userId: state.userId, email: await email(), metadata: { method: "biometric", added: true } });
}

/**
 * Settings → Biometric login off. `which`: "this" removes this phone's key, "others" every key except this phone's
 * (a lost or old phone). Only the signed-in person's own keys, only with the second step done.
 */
export async function removeBiometric(which: "this" | "others", factorId: string | null): Promise<{ ok: boolean; removed: number }> {
  const state = await getMfaState();
  if (!state.userId || !state.staff || !state.verified) return { ok: false, removed: 0 };
  const id = factorId ? z.guid().safeParse(factorId) : null;
  if (which === "this" && !id?.success) return { ok: false, removed: 0 };
  if (!(await rateLimitAll([[`bio-remove:user:${state.userId}`, 20, 900]]))) return { ok: false, removed: 0 };
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.mfa.listFactors();
  const mine = (data?.all ?? []).filter((f) => f.factor_type === "webauthn");
  const keep = id?.success ? id.data : null;
  const drop = which === "this" ? mine.filter((f) => f.id === keep) : mine.filter((f) => f.id !== keep);
  const removed = await deleteOwnKeys(state.userId, drop.map((f) => f.id));
  return { ok: true, removed };
}

/**
 * The person's own keys (listed with their own session first), deleted with the secret key: a session verified by a
 * 6-digit code (0181, couriers / shop users) is not "aal2", and Supabase lets only aal2 sessions remove keys themselves.
 */
async function deleteOwnKeys(userId: string, ids: string[]): Promise<number> {
  let removed = 0;
  for (const id of ids) {
    const { error } = await getSupabaseAdmin().auth.admin.mfa.deleteFactor({ id, userId });
    if (error) console.warn(`[biometric] remove failed: ${error.code ?? error.status ?? "unknown"}`);
    else removed++;
  }
  return removed;
}

/**
 * Before saving a new key: remove half-finished ones (a prompt that was cancelled), so they never pile up. Signed in
 * with a code (not the fingerprint): Supabase only adds a key when no other key exists, so the fingerprint moves to
 * this phone (the other phone's key is removed). Returns how many other phones lost their key.
 */
export async function clearUnfinishedBiometric(): Promise<{ moved: number }> {
  const state = await getMfaState();
  if (!state.userId || !state.staff || !state.verified) return { moved: 0 };
  if (!(await rateLimitAll([[`bio-prepare:user:${state.userId}`, 20, 900]]))) return { moved: 0 };
  const supabase = await createSupabaseServerClient();
  const [{ data }, { data: claims }] = await Promise.all([supabase.auth.mfa.listFactors(), supabase.auth.getClaims()]);
  const keys = (data?.all ?? []).filter((f) => f.factor_type === "webauthn");
  await deleteOwnKeys(state.userId, keys.filter((f) => f.status !== "verified").map((f) => f.id));
  if (claims?.claims?.aal === "aal2") return { moved: 0 };
  const verified = keys.filter((f) => f.status === "verified").map((f) => f.id);
  return { moved: await deleteOwnKeys(state.userId, verified) };
}
