/**
 * Fingerprint / face sign-in on this phone (client-safe helpers). The phone keeps which of the person's saved keys is
 * its own, so the sign-in page offers the fingerprint only on that phone; the key itself never leaves the phone.
 */

/** Ask for the phone's own lock (fingerprint, face or phone PIN), not a USB security key. */
export const BIOMETRIC_CREATE = {
  hints: ["client-device"],
  authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged", requireResidentKey: false },
  attestation: "none",
} as const;

export const BIOMETRIC_REQUEST = { userVerification: "required", hints: ["client-device"] } as const;

export const bioKey = (userId: string) => `abiye-bio:${userId}`;

export function readBioId(userId: string): string | null {
  try { return localStorage.getItem(bioKey(userId)); } catch { return null; }
}

export function writeBioId(userId: string, id: string | null) {
  try { if (id) localStorage.setItem(bioKey(userId), id); else localStorage.removeItem(bioKey(userId)); } catch { /* private mode */ }
}

/** Does this phone have a fingerprint / face / PIN lock the browser can use? */
export async function biometricSupported(): Promise<boolean> {
  try {
    return typeof window !== "undefined" && !!window.PublicKeyCredential
      && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

/** The user closed the phone's prompt (or it timed out): not a failed check. */
export function bioCancelled(error: unknown): boolean {
  const e = error as { code?: string; name?: string; message?: string; cause?: { name?: string } } | null;
  return /abort|cancel|notallowed|timeout/i.test(`${e?.code ?? ""} ${e?.name ?? ""} ${e?.cause?.name ?? ""} ${e?.message ?? ""}`);
}
