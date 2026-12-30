"use server";
import { surfaceUrl } from "@/lib/security/hosts";
import { ACTIVE_COOKIE, SESSION_COOKIE } from "@/lib/security/idle";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { isEmailBlocked, recordSecurityEvent } from "@/lib/security/events";
import { isLoginLocked, recordLoginFailure, recordLoginSuccess } from "@/lib/security/login-lock";
import { isStaffAccount } from "@/lib/auth/mfa";
import { redirect } from "next/navigation";
import { z } from "zod";
import { clientIpKey, rateLimitAll } from "@/lib/security/rate-limit";
import { sha256Hex } from "@/lib/security/tokens";
import { endOtherSessions } from "@/lib/security/single-session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { normalizeEthiopianPhone } from "@/lib/validation/phone";
import { isPhoneLogin, phoneLoginEmail } from "./phone-login";
import { codeAccountFor, deviceTrusted, sendCode, sendCodeToAccount, sendSmsCode, smsGate } from "@/lib/sms/service";
import { getPublicSupabaseEnv } from "@/lib/supabase/public-env";
import { createClient } from "@supabase/supabase-js";
import { ethiopianPhoneSchema } from "@/lib/validation/checkout";
import { getCustomerUser, getSignedInUserId, safeNext } from "./session";
import { maxBirthDate } from "@/lib/age";
import { getSiteSettings } from "@/lib/catalog/settings";

/** Error codes are translation keys under "account.errors". */
export type AccountState = { error?: string; ok?: string; email?: string; name?: string; phone?: string; method?: string };

const email = z.email().max(254);
/** Date of birth: a real date, at least 10 years ago, not before 1900. */
const validBirthDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && v >= "1900-01-01" && v <= maxBirthDate(10);
const password = z.string().min(8).max(72).regex(/[A-Za-z]/).regex(/\d/);

export async function signUpCustomer(_prev: AccountState, fd: FormData): Promise<AccountState> {
  if (fd.get("method") === "phone") return signUpWithPhone(fd);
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
  if (fd.get("acceptPrivacy") !== "on") return { ...values, error: "privacy" };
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
  // 0181: the account is created unconfirmed; a 6-digit code by email confirms it (no link). Secret key after the checks above.
  const { data: created, error } = await getSupabaseAdmin().auth.admin.createUser({
    email: values.email,
    password: String(fd.get("password")),
    email_confirm: false,
    user_metadata: {
      full_name: values.name, accepted_terms: "true", phone: phone.data,
      // Optional; checked again by the database (invalid values are ignored).
      ...(dob ? { date_of_birth: dob } : {}), ...(sex ? { sex } : {}),
    },
  });
  if (error && /already|registered|exists/i.test(error.message)) return { ...values, error: "emailTaken" };
  if (error || !created.user) {
    if (error && /password/i.test(error.message)) return { ...values, error: "weakPassword" };
    if (error && /email_domain_not_allowed|Database error/i.test(error.message)) return { ...values, error: "gmailOnly" };
    console.error("[account] sign-up failed:", error?.code ?? error?.status ?? "no user");
    return { ...values, error: "generic" };
  }
  await recordSignupConsent(created.user.id);
  const sent = await sendCode({ channel: "email", target: values.email, purpose: "signup", userId: created.user.id });
  // Not sent (e.g. too many codes): the account is there; signing in sends a new code.
  if (!sent.ok) return { ...values, error: sent.error === "smsSend" ? "codeSend" : sent.error };
  redirect("/account/verify");
}

/**
 * Sign up with phone + password (no email). Until an SMS company is connected the phone is not verified by code:
 * the account waits for staff approval ("Under verification"). Created with the secret key only after every check.
 */
async function signUpWithPhone(fd: FormData): Promise<AccountState> {
  const values = { name: String(fd.get("fullName") ?? "").trim().slice(0, 120), phone: String(fd.get("phone") ?? "").trim().slice(0, 20), method: "phone" };
  if (values.name.length < 2) return { ...values, error: "name" };
  if (!values.phone) return { ...values, error: "phoneRequired" };
  const phone = ethiopianPhoneSchema.safeParse(values.phone);
  if (!phone.success) return { ...values, error: "phone" };
  if (!password.safeParse(fd.get("password")).success) return { ...values, error: "weakPassword" };
  if (fd.get("password") !== fd.get("confirm")) return { ...values, error: "passwordMismatch" };
  if (fd.get("acceptTerms") !== "on") return { ...values, error: "terms" };
  if (fd.get("acceptPrivacy") !== "on") return { ...values, error: "privacy" };
  const dob = String(fd.get("dateOfBirth") ?? "");
  if (dob && !validBirthDate(dob)) return { ...values, error: "dateOfBirth" };
  const sex = ["female", "male"].includes(String(fd.get("sex"))) ? String(fd.get("sex")) : null;
  const ip = await clientIpKey();
  if (!(await rateLimitAll([[`signup:ip:${ip}`, 5, 3600], [`signup:phone:${sha256Hex(phone.data).slice(0, 32)}`, 3, 3600]]))) {
    await recordSecurityEvent("rate_limited", { metadata: { where: "signup_phone" } });
    return { ...values, error: "rateLimited" };
  }
  if (!(await getSiteSettings()).services.signup) return { ...values, error: "signupPaused" };
  const login = phoneLoginEmail(phone.data);
  const admin = getSupabaseAdmin(); // secret key: only after validation and the rate limit above
  const { data: taken, error: checkError } = await admin.rpc("signup_identity_check", { p_email: login, p_phone: phone.data });
  if (checkError) {
    console.error("[account] phone sign-up check failed:", checkError.code);
    return { ...values, error: "generic" };
  }
  if (taken !== "ok") return { ...values, error: "phoneTaken" };
  const pw = String(fd.get("password"));
  await admin.rpc("allow_phone_signup", { p_email: login }); // one-time pass (the database refuses phone logins without it)
  const { data: created, error } = await admin.auth.admin.createUser({
    email: login, password: pw, email_confirm: true,
    app_metadata: { signup_method: "phone" },
    user_metadata: { full_name: values.name, accepted_terms: "true", phone: phone.data, ...(dob ? { date_of_birth: dob } : {}), ...(sex ? { sex } : {}) },
  });
  if (error) {
    if (/already|registered|exists/i.test(error.message)) return { ...values, error: "phoneTaken" };
    console.error("[account] phone sign-up failed:", error.code ?? error.status);
    return { ...values, error: "generic" };
  }
  if (created.user) await recordSignupConsent(created.user.id);
  // SMS verification on (Admin → SMS verification): a code to the number first; the code page signs them in.
  const gate = await smsGate(phone.data);
  if (gate?.onSignup && created.user) {
    const sent = await sendSmsCode(gate, { phone: phone.data, purpose: "signup", userId: created.user.id });
    if (sent.ok) redirect("/account/verify");
    // The SMS could not be sent: carry on as before (staff check the account).
  }
  // Signed in straight away (to the main page); "Under verification" shows on every page until staff approve it.
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signInWithPassword({ email: login, password: pw });
  redirect("/");
}

export async function signInCustomer(_prev: AccountState, fd: FormData): Promise<AccountState> {
  const typed = String(fd.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  const pw = String(fd.get("password") ?? "");
  // Email, or a +251 phone number (phone accounts, and email accounts that have a phone).
  const asPhone = typed.includes("@") ? null : normalizeEthiopianPhone(typed);
  if ((!asPhone && !email.safeParse(typed).success) || !pw) return { email: typed, error: "invalidLogin" };
  const ip = await clientIpKey();
  if (!(await rateLimitAll([[`login:ip:${ip}`, 20, 900], [`login:email:${sha256Hex(asPhone ?? typed).slice(0, 32)}`, 5, 900]]))) {
    await recordSecurityEvent("rate_limited", { email: asPhone ? undefined : typed, metadata: { where: "customer_login" } });
    return { email: typed, error: "rateLimited" };
  }
  let addr = typed;
  if (asPhone) {
    // Secret key only after the rate limit; an unknown phone gets the same "incorrect" answer as a wrong password.
    const { data } = await getSupabaseAdmin().rpc("login_email_for_phone", { p_phone: asPhone });
    addr = typeof data === "string" && data ? data : phoneLoginEmail(asPhone);
  }
  // Blocked email: refused quietly (no alert, no event — it is already handled).
  if (await isEmailBlocked(addr)) return { email: typed, error: "blocked" };
  // 3 wrong passwords lock the account for a while (even the right password is refused until the lock ends or is opened).
  if (await isLoginLocked(addr)) return { email: typed, error: "locked" };
  // Phone accounts with SMS verification on: password first (without signing this browser in), then a code by SMS.
  if (isPhoneLogin(addr)) {
    const phone = `+${addr.split("@")[0]}`;
    const gate = await smsGate(phone);
    if (gate) {
      const { url, publishableKey } = getPublicSupabaseEnv();
      const probe = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
      const { data: checked, error: pwError } = await probe.auth.signInWithPassword({ email: addr, password: pw });
      if (pwError || !checked.user) return loginFailed(pwError, addr, typed);
      await recordLoginSuccess(addr);
      await probe.auth.signOut({ scope: "local" }); // that check is not a sign-in
      if (!(gate.signinMode === "new_device" && (await deviceTrusted(checked.user.id)))) {
        const sent = await sendSmsCode(gate, { phone, purpose: "signin", userId: checked.user.id });
        if (!sent.ok) return { email: typed, error: sent.error };
        redirect("/account/verify");
      }
    }
  }
  const supabase = await createSupabaseServerClient();
  const { data: signedIn, error } = await supabase.auth.signInWithPassword({ email: addr, password: pw });
  if (!error && signedIn.user) {
    // Belt and braces: the Supabase ban normally refuses the sign-in already.
    const { data: account } = await supabase.from("customer_accounts").select("deactivated_at").eq("id", signedIn.user.id).maybeSingle();
    if (account?.deactivated_at) {
      await supabase.auth.signOut({ scope: "local" });
      return { email: typed, error: "deactivated" };
    }
    // Admin/staff logins are for the dashboard only (also refused by the database when ordering).
    if (await isStaffAccount(supabase)) {
      await recordSecurityEvent("staff_customer_login", { email: addr, userId: signedIn.user.id });
      await supabase.auth.signOut({ scope: "local" });
      return { email: typed, error: "staffAccount" };
    }
  }
  // 0181: email not confirmed yet (the password was right): a new 6-digit code to the email, then the code page.
  if (error && /not confirmed/i.test(error.message) && !isPhoneLogin(addr)) {
    const acc = await codeAccountFor({ email: addr });
    if (acc?.kind === "customer" && acc.email) {
      const sent = await sendCode({ channel: "email", target: acc.email, purpose: "signup", userId: acc.userId });
      if (sent.ok) redirect("/account/verify");
      return { email: typed, error: sent.error === "smsSend" ? "codeSend" : sent.error };
    }
  }
  if (error) return loginFailed(error, addr, typed);
  await recordLoginSuccess(addr);
  await endOtherSessions(supabase, { customer: true });
  // A temporary password from staff must be changed first.
  if (signedIn.user?.user_metadata?.must_change_password) redirect("/account/reset-password?temporary=1");
  // Always the main page after signing in (not the page that asked for it).
  redirect("/");
}

async function loginFailed(error: { code?: string; status?: number; message: string } | null, addr: string, typed: string): Promise<AccountState> {
  console.warn(`[customer-login] failed: ${error?.code ?? "unknown"} (status ${error?.status ?? "?"})`);
  await recordSecurityEvent("customer_login_failed", { email: addr, metadata: { code: error?.code ?? "unknown" } });
  if (error?.code === "user_banned") return { email: typed, error: "deactivated" };
  if (await recordLoginFailure(addr, "customer_login", error)) return { email: typed, error: "locked" };
  return { email: typed, error: error && /not confirmed/i.test(error.message) ? "notConfirmed" : "invalidLogin" };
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

/**
 * Forgot password (0181): email or phone → a 6-digit code (SMS when SMS codes are on for the number, otherwise to the
 * account's email) → the code page signs the browser in → choose a new password. Phone-only accounts without SMS get a
 * temporary password from staff. Staff accounts typed here keep the reset link email.
 */
export async function requestPasswordReset(_prev: AccountState, fd: FormData): Promise<AccountState> {
  const addr = String(fd.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  const resetPhone = addr.includes("@") ? null : normalizeEthiopianPhone(addr);
  if (!resetPhone && !email.safeParse(addr).success) return { error: "email" };
  const ip = await clientIpKey();
  if (!(await rateLimitAll([[`reset:ip:${ip}`, 5, 3600], [`reset:addr:${sha256Hex(resetPhone ?? addr).slice(0, 32)}`, 3, 3600]]))) {
    return { email: addr, error: "rateLimited" };
  }
  if (!resetPhone && (await isEmailBlocked(addr))) return { ok: "resetSent", email: addr }; // same answer, nothing sent
  // Secret key only after the checks above.
  const acc = await codeAccountFor(resetPhone ? { phone: resetPhone } : { email: addr });
  if (acc?.kind === "customer" && acc.active) {
    const sent = await sendCodeToAccount(acc, "reset", !!resetPhone);
    if (!sent) return { ok: "phoneReset", email: addr };
    if (!sent.ok) return { email: addr, error: sent.error === "smsSend" && sent.channel === "email" ? "codeSend" : sent.error };
    redirect("/account/verify");
  }
  if (resetPhone) return { ok: "phoneReset", email: addr };
  // Not a customer account (staff use the link email) or unknown: the same answer either way.
  if (!acc) {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.resetPasswordForEmail(addr);
  }
  return { ok: "resetSent", email: addr };
}

/** After following the reset link (/auth/confirm signs the user in for this). */
export async function setNewPassword(_prev: AccountState, fd: FormData): Promise<AccountState> {
  if (!password.safeParse(fd.get("password")).success) return { error: "weakPassword" };
  if (fd.get("password") !== fd.get("confirm")) return { error: "passwordMismatch" };
  // Staff use the same reset link: any signed-in account (from the email link) may set its password.
  if (!(await getSignedInUserId())) return { error: "linkExpired" };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password: String(fd.get("password")), data: { must_change_password: null } });
  if (error) {
    // Accounts with two-step login (staff) must enter their authenticator code first.
    if (error.code === "insufficient_aal" || /aal2/i.test(error.message)) {
      redirect(`/admin/mfa?next=${encodeURIComponent("/account/reset-password")}`);
    }
    if (error.code === "same_password" || /different from the old/i.test(error.message)) return { error: "samePassword" };
    return { error: /reauthentic|recent/i.test(error.message) ? "linkExpired" : "generic" };
  }
  // A new password from the reset link opens an account locked after 3 wrong passwords.
  await supabase.rpc("account_unlock_after_reset").then(() => undefined, () => undefined);
  // 0192: an activation email (account made by staff): on to the sign-in of the app the account is for.
  const activate = String(fd.get("activate") ?? "");
  if (["courier", "business", "staff"].includes(activate)) {
    await supabase.auth.signOut({ scope: "local" }); // the apps sign in on their own address
    const base = surfaceUrl(activate === "staff" ? "staff" : activate === "courier" ? "courier" : "business");
    redirect(`${base ?? ""}/admin/login?activated=1`);
  }
  if (activate === "customer") redirect("/?welcome=1");
  // Staff (same login system) go straight back to the admin dashboard.
  redirect((await isStaffAccount(supabase)) ? "/admin?passwordChanged=1" : "/account/settings?passwordChanged=1");
}

export async function updateCustomerAccount(_prev: AccountState, fd: FormData): Promise<AccountState> {
  const user = await getCustomerUser();
  if (!user) redirect("/account/login?next=/account/details");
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

/** Both boxes were ticked: the database records the privacy policy and the current customer terms (0188; skipped before it). */
async function recordSignupConsent(userId: string): Promise<void> {
  const { error } = await getSupabaseAdmin().rpc("record_signup_consent", { p_user: userId });
  if (error) console.error("[account] sign-up consent not recorded:", error.code);
}
