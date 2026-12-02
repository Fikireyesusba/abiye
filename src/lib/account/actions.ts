"use server";
import { ACTIVE_COOKIE, SESSION_COOKIE } from "@/lib/security/idle";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { isEmailBlocked, recordSecurityEvent } from "@/lib/security/events";
import { isStaffAccount } from "@/lib/auth/mfa";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getServerEnv } from "@/lib/env";
import { clientIpKey, rateLimitAll } from "@/lib/security/rate-limit";
import { sha256Hex } from "@/lib/security/tokens";
import { endOtherSessions } from "@/lib/security/single-session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { ethiopianPhoneSchema } from "@/lib/validation/checkout";
import { getCustomerUser, getSignedInUserId, safeNext } from "./session";
import { maxBirthDate } from "@/lib/age";
import { getSiteSettings } from "@/lib/catalog/settings";

/** Error codes are translation keys under "account.errors". */
export type AccountState = { error?: string; ok?: string; email?: string; name?: string; phone?: string };

const email = z.email().max(254);
/** Date of birth: a real date, at least 10 years ago, not before 1900. */
const validBirthDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && v >= "1900-01-01" && v <= maxBirthDate(10);
const password = z.string().min(8).max(72).regex(/[A-Za-z]/).regex(/\d/);

export async function signUpCustomer(_prev: AccountState, fd: FormData): Promise<AccountState> {
  const values = {
    name: String(fd.get("fullName") ?? "").trim().slice(0, 120),
    email: String(fd.get("email") ?? "").trim().toLowerCase().slice(0, 254),
    phone: String(fd.get("phone") ?? "").trim().slice(0, 20),
  };
  if (values.name.length < 2) return { ...values, error: "name" };
  if (!email.safeParse(values.email).success) return { ...values, error: "email" };
  if (!values.phone) return { ...values, error: "phoneRequired" };
  const phone = ethiopianPhoneSchema.safeParse(values.phone);
  if (!phone.success) return { ...values, error: "phone" };
  if (!password.safeParse(fd.get("password")).success) return { ...values, error: "weakPassword" };
  if (fd.get("password") !== fd.get("confirm")) return { ...values, error: "passwordMismatch" };
  if (fd.get("acceptTerms") !== "on") return { ...values, error: "terms" };
  const dob = String(fd.get("dateOfBirth") ?? "");
  if (dob && !validBirthDate(dob)) return { ...values, error: "dateOfBirth" };
  const sex = ["female", "male"].includes(String(fd.get("sex"))) ? String(fd.get("sex")) : null;

  const ip = await clientIpKey();
  if (!(await rateLimitAll([[`signup:ip:${ip}`, 5, 3600]]))) {
    await recordSecurityEvent("rate_limited", { email: values.email, metadata: { where: "signup" } });
    return { ...values, error: "rateLimited" };
  }
  // Blocked email: refused quietly (no alert, no event — it is already handled).
  if (await isEmailBlocked(values.email)) return { ...values, error: "blocked" };
  // New accounts paused (Admin → Manage services).
  if (!(await getSiteSettings()).services.signup) return { ...values, error: "signupPaused" };

  const supabase = await createSupabaseServerClient();
  // New accounts: Gmail addresses only (the database refuses others as well).
  const { data: allowed } = await supabase.rpc("signup_email_allowed", { p_email: values.email });
  if (allowed === false) return { ...values, error: "gmailOnly" };
  // One account per email and per phone — active, waiting or deactivated (checked with the secret key, after the checks above).
  const { data: taken, error: checkError } = await getSupabaseAdmin().rpc("signup_identity_check", { p_email: values.email, p_phone: phone.data });
  // PGRST202 / 42883: migration 0087 not run yet — sign-up keeps working (the email is still unique in Supabase).
  if (checkError && checkError.code !== "PGRST202" && checkError.code !== "42883") {
    console.error("[account] sign-up identity check failed:", checkError.code);
    return { ...values, error: "generic" };
  }
  if (taken === "email_taken") return { ...values, error: "emailTaken" };
  if (taken === "phone_taken") return { ...values, error: "phoneTaken" };
  const { error } = await supabase.auth.signUp({
    email: values.email,
    password: String(fd.get("password")),
    options: {
      data: {
        full_name: values.name, accepted_terms: "true", phone: phone.data,
        // Optional; checked again by the database (invalid values are ignored).
        ...(dob ? { date_of_birth: dob } : {}), ...(sex ? { sex } : {}),
      },
      emailRedirectTo: `${getServerEnv().APP_URL}/account`,
    },
  });
  if (error && /already|registered/i.test(error.message)) return { ...values, error: "emailTaken" };
  if (error) {
    if (/password/i.test(error.message)) return { ...values, error: "weakPassword" };
    if (/email_domain_not_allowed|Database error saving new user/i.test(error.message)) return { ...values, error: "gmailOnly" };
    console.error("[account] sign-up failed:", error.code ?? error.status);
    return { ...values, error: "generic" };
  }
  return { ok: "checkEmail", email: values.email };
}

export async function signInCustomer(_prev: AccountState, fd: FormData): Promise<AccountState> {
  const addr = String(fd.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  const pw = String(fd.get("password") ?? "");
  if (!email.safeParse(addr).success || !pw) return { email: addr, error: "invalidLogin" };
  const ip = await clientIpKey();
  if (!(await rateLimitAll([[`login:ip:${ip}`, 20, 900], [`login:email:${sha256Hex(addr).slice(0, 32)}`, 5, 900]]))) {
    await recordSecurityEvent("rate_limited", { email: addr, metadata: { where: "customer_login" } });
    return { email: addr, error: "rateLimited" };
  }
  // Blocked email: refused quietly (no alert, no event — it is already handled).
  if (await isEmailBlocked(addr)) return { email: addr, error: "blocked" };
  const supabase = await createSupabaseServerClient();
  const { data: signedIn, error } = await supabase.auth.signInWithPassword({ email: addr, password: pw });
  if (!error && signedIn.user) {
    // Belt and braces: the Supabase ban normally refuses the sign-in already.
    const { data: account } = await supabase.from("customer_accounts").select("deactivated_at").eq("id", signedIn.user.id).maybeSingle();
    if (account?.deactivated_at) {
      await supabase.auth.signOut({ scope: "local" });
      return { email: addr, error: "deactivated" };
    }
    // Admin/staff logins are for the dashboard only (also refused by the database when ordering).
    if (await isStaffAccount(supabase)) {
      await recordSecurityEvent("staff_customer_login", { email: addr, userId: signedIn.user.id });
      await supabase.auth.signOut({ scope: "local" });
      return { email: addr, error: "staffAccount" };
    }
  }
  if (error) {
    console.warn(`[customer-login] failed: ${error.code ?? "unknown"} (status ${error.status ?? "?"})`);
    await recordSecurityEvent("customer_login_failed", { email: addr, metadata: { code: error.code ?? "unknown" } });
    if (error.code === "user_banned") return { email: addr, error: "deactivated" };
    return { email: addr, error: /not confirmed/i.test(error.message) ? "notConfirmed" : "invalidLogin" };
  }
  await endOtherSessions(supabase, { customer: true });
  redirect(safeNext(fd.get("next")));
}

export async function resendConfirmation(_prev: AccountState, fd: FormData): Promise<AccountState> {
  const addr = String(fd.get("email") ?? "").trim().toLowerCase();
  if (!email.safeParse(addr).success) return { error: "email" };
  const ip = await clientIpKey();
  if (!(await rateLimitAll([[`resend:ip:${ip}`, 5, 3600], [`resend:email:${sha256Hex(addr).slice(0, 32)}`, 3, 3600]]))) {
    return { email: addr, error: "rateLimited" };
  }
  if (await isEmailBlocked(addr)) return { ok: "checkEmail", email: addr };
  const supabase = await createSupabaseServerClient();
  await supabase.auth.resend({ type: "signup", email: addr });
  return { ok: "checkEmail", email: addr };
}

export async function requestPasswordReset(_prev: AccountState, fd: FormData): Promise<AccountState> {
  const addr = String(fd.get("email") ?? "").trim().toLowerCase();
  if (!email.safeParse(addr).success) return { error: "email" };
  const ip = await clientIpKey();
  if (!(await rateLimitAll([[`reset:ip:${ip}`, 5, 3600], [`reset:email:${sha256Hex(addr).slice(0, 32)}`, 3, 3600]]))) {
    return { email: addr, error: "rateLimited" };
  }
  if (await isEmailBlocked(addr)) return { ok: "resetSent", email: addr }; // same answer, nothing sent
  const supabase = await createSupabaseServerClient();
  await supabase.auth.resetPasswordForEmail(addr);
  return { ok: "resetSent", email: addr }; // same answer for unknown emails
}

/** After following the reset link (/auth/confirm signs the user in for this). */
export async function setNewPassword(_prev: AccountState, fd: FormData): Promise<AccountState> {
  if (!password.safeParse(fd.get("password")).success) return { error: "weakPassword" };
  if (fd.get("password") !== fd.get("confirm")) return { error: "passwordMismatch" };
  // Staff use the same reset link: any signed-in account (from the email link) may set its password.
  if (!(await getSignedInUserId())) return { error: "linkExpired" };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password: String(fd.get("password")) });
  if (error) {
    // Accounts with two-step login (staff) must enter their authenticator code first.
    if (error.code === "insufficient_aal" || /aal2/i.test(error.message)) {
      redirect(`/admin/mfa?next=${encodeURIComponent("/account/reset-password")}`);
    }
    if (error.code === "same_password" || /different from the old/i.test(error.message)) return { error: "samePassword" };
    return { error: /reauthentic|recent/i.test(error.message) ? "linkExpired" : "generic" };
  }
  // Staff (same login system) go straight back to the admin dashboard.
  redirect((await isStaffAccount(supabase)) ? "/admin?passwordChanged=1" : "/account?passwordChanged=1");
}

export async function updateCustomerAccount(_prev: AccountState, fd: FormData): Promise<AccountState> {
  const user = await getCustomerUser();
  if (!user) redirect("/account/login?next=/account");
  const supabase = await createSupabaseServerClient();
  // Name and phone are filled in once; after that only staff can change them (the database enforces it too).
  const { data: current } = await supabase.from("customer_accounts").select("full_name, phone, date_of_birth, sex").eq("id", user.id).maybeSingle();
  const dob = String(fd.get("dateOfBirth") ?? "");
  if (!current?.date_of_birth && dob && !validBirthDate(dob)) return { error: "dateOfBirth" };
  const sex = ["female", "male"].includes(String(fd.get("sex"))) ? String(fd.get("sex")) : null;
  const nameLocked = !!current?.full_name?.trim();
  const phoneLocked = !!current?.phone;
  const name = String(fd.get("fullName") ?? "").trim();
  if (!nameLocked && (name.length < 2 || name.length > 120)) return { error: "name" };
  const rawPhone = String(fd.get("phone") ?? "").trim();
  const phone = !phoneLocked && rawPhone ? ethiopianPhoneSchema.safeParse(rawPhone) : null;
  if (phone && !phone.success) return { error: "phone" };
  const zone = String(fd.get("zoneId") ?? "");
  if (zone && !/^[0-9a-f-]{36}$/.test(zone)) return { error: "generic" };
  const address = String(fd.get("address") ?? "").trim().replace(/\s+/g, " ");
  if (address && (address.length < 3 || address.length > 300)) return { error: "address" };
  const { error } = await supabase
    .from("customer_accounts")
    .update({
      ...(nameLocked ? {} : { full_name: name }),
      ...(phoneLocked || !phone?.success ? {} : { phone: phone.data }),
      ...(current?.date_of_birth || !dob ? {} : { date_of_birth: dob }),
      ...(current?.sex || !sex ? {} : { sex }),
      default_zone_id: zone || null, default_address: address || null,
    })
    .eq("id", user.id);
  if (!error) { revalidatePath("/account"); revalidatePath("/account/details"); }
  if (error && /phone_taken/.test(error.message)) return { error: "phoneTaken" };
  return error ? { error: "generic" } : { ok: "saved" };
}

/** "This order belongs to another account": sign out, then sign in again and return to the page. */
export async function switchCustomerAccount(fd: FormData): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect(`/account/login?next=${encodeURIComponent(safeNext(fd.get("next")))}`);
}

export async function signOutCustomer(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  const jar = await cookies();
  jar.delete(ACTIVE_COOKIE);
  jar.delete(SESSION_COOKIE);
  redirect("/");
}
