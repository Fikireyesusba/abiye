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
}

export async function getMfaState(): Promise<MfaState> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getClaims();
  const userId = typeof data?.claims?.sub === "string" ? data.claims.sub : null;
  if (!userId) return { userId: null, staff: false, biometricIds: [], verified: false, factorId: null, role: null };
  const [status, factors] = await Promise.all([supabase.rpc("my_staff_status"), supabase.auth.mfa.listFactors()]);
  const st = status.error ? null : (status.data as { staff?: boolean; role?: string | null } | null);
  const staff = st ? !!st.staff : await isStaffAccount(supabase);
  const factorId = factors.data?.totp.find((f) => f.status === "verified")?.id ?? null;
  const biometricIds = staff && biometricRole(st?.role) ? (factors.data?.webauthn ?? []).filter((f) => f.status === "verified").map((f) => f.id) : [];
  const app = staff && biometricRole(st?.role);
  // Couriers / shop users: verified by a code or a remembered phone (the database knows, 0181).
  const verified = data?.claims?.aal === "aal2" || (app && !!(st as { mfa_verified?: boolean } | null)?.mfa_verified);
  return { userId, staff, biometricIds, verified, factorId, role: st?.role ?? null };
}
