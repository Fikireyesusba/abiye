import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createSupabaseServerClient>>;

/**
 * Is the signed-in user an active staff member? Works before the second
 * login step. Falls back to my_admin_context on a database without
 * migration 0021 (where the admin context does not need the second step).
 */
export async function isStaffAccount(supabase: Client): Promise<boolean> {
  const { data, error } = await supabase.rpc("my_staff_status");
  if (!error) return !!(data as { staff?: boolean } | null)?.staff;
  const { data: ctx } = await supabase.rpc("my_admin_context");
  return !!ctx;
}

/** Permission sets that use the Courier / Business apps, where fingerprint / face can replace the 6-digit code. */
export const BIOMETRIC_ROLES = ["courier", "partner"] as const;
export const biometricRole = (role: string | null | undefined) => (BIOMETRIC_ROLES as readonly string[]).includes(role ?? "");

export interface MfaState {
  userId: string | null;
  staff: boolean;
  /** Fingerprint / face keys saved by this person (Courier / Business apps only); the phone keeps which one is its own. */
  biometricIds: string[];
  /** The session passed the second step (authenticator code). */
  verified: boolean;
  /** The verified authenticator to ask a code for, if one is set up. */
  factorId: string | null;
  /** Permission set key (courier / partner use a code on a new phone instead of the authenticator, 0181). */
  role: string | null;
  /** Office staff (0186): this session still has to enter the 6-digit code sent to the work email (before the authenticator). */
  needsEmailCode: boolean;
}

export async function getMfaState(): Promise<MfaState> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getClaims();
  const userId = typeof data?.claims?.sub === "string" ? data.claims.sub : null;
  if (!userId) return { userId: null, staff: false, biometricIds: [], verified: false, factorId: null, role: null, needsEmailCode: false };
  const [status, factors] = await Promise.all([supabase.rpc("my_staff_status"), supabase.auth.mfa.listFactors()]);
  const st = status.error ? null : (status.data as { staff?: boolean; role?: string | null; mfa_verified?: boolean; email_code?: boolean } | null);
  const staff = st ? !!st.staff : await isStaffAccount(supabase);
  const factorId = factors.data?.totp.find((f) => f.status === "verified")?.id ?? null;
  const biometricIds = staff && biometricRole(st?.role) ? (factors.data?.webauthn ?? []).filter((f) => f.status === "verified").map((f) => f.id) : [];
  const app = staff && biometricRole(st?.role);
  // Couriers / shop users: verified by a code or a remembered phone (the database knows, 0181).
  // Office staff (0186): the emailed code first (a database without 0186 has no email_code: the step is skipped there).
  const needsEmailCode = staff && !app && st?.email_code === false;
  // The database decides (private.mfa_verified: the authenticator, plus the emailed code for office staff).
  const verified = st && typeof st.mfa_verified === "boolean" ? st.mfa_verified : data?.claims?.aal === "aal2";
  return { userId, staff, biometricIds, verified, factorId, role: st?.role ?? null, needsEmailCode };
}
