import "server-only";
import { getSiteSettings } from "@/lib/catalog/settings";
import { buildActivationEmail, type ActivationApp } from "@/lib/email/branded";
import { sendAccountEmail } from "@/lib/email/dispatch";
import { getServerEnv } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export type ActivationResult =
  | { ok: true; userId: string; sent: boolean }
  | { ok: false; error: "exists" | "limit" | "failed" };

async function emailLink(app: ActivationApp, to: string, name: string | null, type: "invite" | "recovery", hashedToken: string, key: string) {
  const appUrl = getServerEnv().APP_URL;
  // Opened on the shop address: /auth/confirm checks the token, records the email as verified, then "choose your password".
  const link = `${appUrl}/auth/confirm?token_hash=${encodeURIComponent(hashedToken)}&type=${type}&app=${app}`;
  const business = (await getSiteSettings()).business.name.en || "Abiye";
  return sendAccountEmail(to, buildActivationEmail(app, { name, link }, { business, appUrl }), key);
}

/**
 * 0192: a new account made by staff. The sign-in is created without a password; the activation email (our own design,
 * sent by the website) confirms the address and lets the person choose their password. Callers have checked the
 * staff member's permission, validated the input and rate-limited the request (secret key used only after that).
 */
export async function createWithActivation(app: ActivationApp, email: string, name: string | null): Promise<ActivationResult> {
  const { data, error } = await getSupabaseAdmin().auth.admin.generateLink({ type: "invite", email, options: { data: name ? { full_name: name } : undefined } });
  if (error || !data.user || !data.properties?.hashed_token) {
    if (error?.code === "email_exists" || /already|registered|exists/i.test(error?.message ?? "")) return { ok: false, error: "exists" };
    console.error("[activation] create failed:", error?.code ?? error?.status ?? "no link");
    return { ok: false, error: error?.status === 429 ? "limit" : "failed" };
  }
  const sent = await emailLink(app, email, name, "invite", data.properties.hashed_token, `activation-${data.user.id}`);
  return { ok: true, userId: data.user.id, sent };
}

/** A new activation email for an account that exists (not activated yet, or the link expired): a fresh one-time link. */
export async function resendActivation(app: ActivationApp, email: string, name: string | null): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().auth.admin.generateLink({ type: "recovery", email });
  if (error || !data.properties?.hashed_token) {
    console.error("[activation] resend failed:", error?.code ?? error?.status ?? "no link");
    return false;
  }
  return emailLink(app, email, name, "recovery", data.properties.hashed_token, `activation-${data.user?.id ?? email}-${Date.now()}`);
}
