"use server";
import { getLocale } from "next-intl/server";
import { toAppError } from "@/lib/errors";
import { clientIpKey, rateLimitAll } from "@/lib/security/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { applicationSchema } from "@/lib/validation/application";

export interface ApplyState {
  number?: string;
  error?: string;
  /** The field the error is about (shown under it). */
  field?: string;
}

/**
 * Public "Sell on Abiye" / "Deliver with Abiye" form. Anyone may apply (no account needed), so the
 * input is validated and rate limited before the server key is used; the database checks it again.
 */
export async function submitApplication(_prev: ApplyState, form: FormData): Promise<ApplyState> {
  // Bots fill every field, including this hidden one.
  if (String(form.get("website") ?? "") !== "") return { number: "AP-0" };
  const str = (k: string) => (form.get(k) == null ? undefined : String(form.get(k)));
  const parsed = applicationSchema.safeParse({
    kind: str("kind"),
    locale: (await getLocale()) === "am" ? "am" : "en",
    fullName: str("fullName") ?? "",
    phone: str("phone") ?? "",
    email: str("email"),
    city: str("city") ?? "",
    hasLicence: form.get("hasLicence") === "on",
    message: str("message"),
    consent: form.get("consent") === "on",
    businessName: str("businessName") ?? "",
    products: str("products"),
    vehicle: str("vehicle"),
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = String(issue?.path[0] ?? "");
    return { error: field === "phone" ? "invalid_phone" : "invalid_request", field };
  }
  const a = parsed.data;
  const ip = await clientIpKey();
  if (!(await rateLimitAll([[`apply:ip:${ip}`, 5, 3600], [`apply:phone:${a.phone}`, 3, 86400]]))) return { error: "rate_limited" };

  const { data, error } = await getSupabaseAdmin().rpc("submit_partner_application", {
    p: {
      kind: a.kind, full_name: a.fullName, phone: a.phone, email: a.email ?? null, city: a.city, has_licence: a.hasLicence,
      message: a.message ?? null, locale: a.locale,
      ...(a.kind === "shop" ? { business_name: a.businessName, products: a.products ?? null } : { vehicle: a.vehicle }),
    },
  });
  if (error) {
    const code = toAppError(error).code;
    if (code === "unexpected") console.error("[apply] submit failed:", error.message);
    return { error: code };
  }
  return { number: String((data as { number?: string } | null)?.number ?? "") };
}
