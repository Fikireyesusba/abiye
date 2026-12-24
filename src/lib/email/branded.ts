/**
 * The branded email frame for account emails (verification codes; the Supabase templates in supabase/templates use the
 * same design). Table layout with inline styles: works in Gmail, Outlook and phone mail apps. Pure functions, every
 * value HTML-escaped.
 */
import type { BuiltEmail } from "./templates";

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const BRAND = { dark: "#0b2e23", primary: "#14523f", accent: "#e8b64c", ink: "#1c2b26", muted: "#6b7a74", line: "#e6ece9", bg: "#f3f6f4" };

export interface BrandedParts {
  business: string;
  appUrl: string;
  /** Shown in the inbox list next to the subject. */
  preheader: string;
  eyebrow: string;
  title: string;
  /** Plain text paragraphs (escaped here). */
  intro: string[];
  /** Big 6-digit code. */
  code?: string;
  /** A button (used by the Supabase templates). */
  button?: { href: string; label: string };
  /** Small grey note under the box. */
  note: string;
}

/** The HTML frame. `raw` values (the Supabase `{{ .X }}` placeholders) are passed through unescaped by the caller. */
export function brandedHtml(p: BrandedParts): string {
  const b = BRAND;
  const codeBox = p.code
    ? `<tr><td style="padding:8px 40px 4px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${b.bg};border:1px solid ${b.line};border-radius:14px">
          <tr><td align="center" style="padding:22px 12px 8px;font:600 12px/1 Arial,Helvetica,sans-serif;letter-spacing:2px;text-transform:uppercase;color:${b.muted}">Your code</td></tr>
          <tr><td align="center" style="padding:4px 12px 22px;font:700 40px/1.1 'Courier New',Courier,monospace;letter-spacing:12px;color:${b.dark}">${esc(p.code)}</td></tr>
        </table>
      </td></tr>`
    : "";
  const button = p.button
    ? `<tr><td align="center" style="padding:12px 40px 8px">
        <a href="${p.button.href}" style="display:inline-block;background:${b.primary};background-image:linear-gradient(135deg,${b.primary},${b.dark});color:#ffffff;font:600 16px/1 Arial,Helvetica,sans-serif;padding:16px 32px;border-radius:12px;text-decoration:none">${esc(p.button.label)}</a>
      </td></tr>`
    : "";
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(p.title)}</title></head>
<body style="margin:0;padding:0;background:${b.bg}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(p.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${b.bg}">
<tr><td align="center" style="padding:32px 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:20px;overflow:hidden;box-shadow:0 8px 30px rgba(11,46,35,.08)">
    <tr><td style="background:${b.dark};background-image:linear-gradient(135deg,${b.primary} 0%,${b.dark} 70%);padding:28px 40px">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="width:40px;height:40px;border-radius:12px;background:${b.accent};text-align:center;font:800 22px/40px Arial,Helvetica,sans-serif;color:${b.dark}">${esc(p.business.slice(0, 1).toUpperCase())}</td>
        <td style="padding-left:12px;font:700 20px/1 Arial,Helvetica,sans-serif;color:#ffffff;letter-spacing:.3px">${esc(p.business)}</td>
      </tr></table>
    </td></tr>
    <tr><td style="padding:36px 40px 6px;font:700 12px/1 Arial,Helvetica,sans-serif;letter-spacing:2px;text-transform:uppercase;color:${b.primary}">${esc(p.eyebrow)}</td></tr>
    <tr><td style="padding:6px 40px 10px;font:700 26px/1.25 Arial,Helvetica,sans-serif;color:${b.ink}">${esc(p.title)}</td></tr>
    ${p.intro.map((t) => `<tr><td style="padding:6px 40px;font:400 16px/1.6 Arial,Helvetica,sans-serif;color:${b.ink}">${esc(t)}</td></tr>`).join("")}
    ${codeBox}
    ${button}
    <tr><td style="padding:18px 40px 32px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-left:3px solid ${b.accent};background:#fbf7ec;border-radius:6px">
        <tr><td style="padding:12px 16px;font:400 13px/1.55 Arial,Helvetica,sans-serif;color:${b.ink}">🔒 ${esc(p.note)}</td></tr>
      </table>
    </td></tr>
  </table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
    <tr><td align="center" style="padding:20px 12px 0;font:400 12px/1.6 Arial,Helvetica,sans-serif;color:${b.muted}">
      ${esc(p.business)} · <a href="${esc(p.appUrl)}" style="color:${b.muted}">${esc(p.appUrl.replace(/^https?:\/\//, ""))}</a><br>You get this email because someone used this address on ${esc(p.business)}.
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`;
}

export type CodePurpose = "signup" | "reset" | "signin" | "device" | "staff";

const COPY: Record<CodePurpose, { subject: string; eyebrow: string; title: string; intro: string }> = {
  signup: { subject: "confirm your email", eyebrow: "Welcome", title: "Confirm your email", intro: "Enter this code to finish creating your account." },
  reset: { subject: "reset your password", eyebrow: "Password reset", title: "Reset your password", intro: "Enter this code to choose a new password." },
  signin: { subject: "your sign-in code", eyebrow: "Sign in", title: "Your sign-in code", intro: "Enter this code to finish signing in." },
  staff: { subject: "your staff sign-in code", eyebrow: "Staff sign-in", title: "Your sign-in code", intro: "Enter this code to continue signing in to Abiye. Then you enter the code from your authenticator app. If you did not just sign in, tell the technical team right away." },
  device: { subject: "sign in on a new phone", eyebrow: "New device", title: "Signing in on a new phone?", intro: "Enter this code in the app to confirm it is you. We will remember this phone for 30 days." },
};

/** A 6-digit code email (sign-up, password reset, new phone). */
export function buildCodeEmail(code: string, purpose: CodePurpose, ctx: { business: string; appUrl: string; minutes: number }): BuiltEmail {
  const c = COPY[purpose];
  const subject = `${code} — ${ctx.business}: ${c.subject}`;
  const note = `The code works for ${ctx.minutes} minutes. Never share it: ${ctx.business} staff will never ask for it. Did not ask for it? Ignore this email — nothing changes.`;
  const html = brandedHtml({
    business: ctx.business, appUrl: ctx.appUrl, preheader: `Your code is ${code}`, eyebrow: c.eyebrow, title: c.title,
    intro: [c.intro], code, note,
  });
  const text = `${c.title}\n\n${c.intro}\n\nYour code: ${code}\n\n${note}\n\n${ctx.business} · ${ctx.appUrl}`;
  return { subject, html, text };
}

/**
 * The Supabase Auth emails (pasted into Supabase → Authentication → Emails → Templates; `{{ .X }}` are Supabase's
 * placeholders). Customers and app users get 6-digit codes from the website instead; these are for staff (invite,
 * password reset after a lock) and older links.
 */
export function authTemplates(): { file: string; subject: string; html: string }[] {
  const base = { business: "Abiye", appUrl: "https://www.abiye.site" };
  const link = (type: string, next: string) => `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=${type}&next=${next}`;
  return [
    {
      file: "confirm.html", subject: "Confirm your Abiye account",
      html: brandedHtml({ ...base, preheader: "One tap to activate your Abiye account.", eyebrow: "Welcome", title: "Confirm your email",
        intro: ["Thanks for joining Abiye. Confirm your email address to activate your account."],
        button: { href: link("email", "/account"), label: "Confirm my email" },
        note: "The link works for 24 hours. Did not sign up? Ignore this email — no account is activated." }),
    },
    {
      file: "invite.html", subject: "You've been invited to Abiye",
      html: brandedHtml({ ...base, preheader: "Your Abiye account is ready — choose your password.", eyebrow: "Invitation", title: "You're invited to Abiye",
        intro: ["An account has been created for you.", "Choose your password to activate it."],
        button: { href: link("invite", "/account"), label: "Accept invitation" },
        note: "The link works for 24 hours and only once. Not expecting this? Ignore this email." }),
    },
    {
      file: "recovery.html", subject: "Reset your Abiye password",
      html: brandedHtml({ ...base, preheader: "Choose a new password for your Abiye account.", eyebrow: "Password reset", title: "Reset your password",
        intro: ["We received a request to reset your Abiye password.", "Tap the button to choose a new one."],
        button: { href: link("recovery", "/account/reset-password"), label: "Choose a new password" },
        note: "The link works for one hour and only once. Did not ask for it? Ignore this email — your password stays the same. Abiye staff will never ask for your password." }),
    },
  ];
}
