/**
 * Phone accounts (SMS verification comes later): such a customer signs in with their +251 phone and a password.
 * Behind the scenes the login is a hidden address that never receives email (migration 0089).
 */
export const PHONE_LOGIN_DOMAIN = "phone.abiye.invalid";

/** "+251911223344" → "251911223344@phone.abiye.invalid" */
export const phoneLoginEmail = (canonicalPhone: string) => `${canonicalPhone.replace(/\D/g, "")}@${PHONE_LOGIN_DOMAIN}`;

export const isPhoneLogin = (email: string | null | undefined) => !!email && email.toLowerCase().endsWith(`@${PHONE_LOGIN_DOMAIN}`);

/** The email to show people: none for phone accounts. */
export const shownEmail = (email: string | null | undefined) => (isPhoneLogin(email) ? null : email ?? null);

/** What to show as "signed in as": the email, or the phone number for phone accounts ("+251 91 122 3344"). */
export function loginLabel(email: string | null | undefined): string {
  if (!email) return "";
  if (!isPhoneLogin(email)) return email;
  const digits = email.split("@")[0];
  const n = digits.slice(3);
  return /^251\d{9}$/.test(digits) ? `+251 ${n.slice(0, 2)} ${n.slice(2, 5)} ${n.slice(5)}` : `+${digits}`;
}
