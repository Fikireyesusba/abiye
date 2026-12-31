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
  /** Progress list (identity check): each step with its state. */
  steps?: { label: string; state: "done" | "waiting" | "todo" | "failed"; text: string }[];
  /** A highlighted reason (e.g. why a photo was not accepted). */
  reason?: string;
  /** Replaces the default "why you get this email" line. */
  footer?: string;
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
  const STEP = {
    done: { icon: "✓", fg: "#ffffff", bg: b.primary, text: b.primary },
    waiting: { icon: "…", fg: b.dark, bg: b.accent, text: "#8a6512" },
    todo: { icon: "○", fg: b.muted, bg: "#ffffff", text: b.muted },
    failed: { icon: "!", fg: "#ffffff", bg: "#b42318", text: "#b42318" },
  } as const;
  const steps = p.steps?.length
    ? `<tr><td style="padding:12px 40px 4px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${b.bg};border:1px solid ${b.line};border-radius:14px">
          ${p.steps.map((s, i) => {
            const st = STEP[s.state];
            return `<tr><td style="padding:${i === 0 ? 16 : 8}px 18px ${i === p.steps!.length - 1 ? 16 : 8}px">
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr>
                <td width="28" style="width:28px;height:28px;border-radius:14px;border:1px solid ${s.state === "todo" ? b.line : st.bg};background:${st.bg};text-align:center;font:700 14px/28px Arial,Helvetica,sans-serif;color:${st.fg}">${st.icon}</td>
                <td style="padding-left:12px;font:600 15px/1.3 Arial,Helvetica,sans-serif;color:${b.ink}">${esc(s.label)}</td>
                <td align="right" style="font:600 13px/1.3 Arial,Helvetica,sans-serif;color:${st.text}">${esc(s.text)}</td>
              </tr></table>
            </td></tr>`;
          }).join("")}
        </table>
      </td></tr>`
    : "";
  const reason = p.reason
    ? `<tr><td style="padding:12px 40px 4px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-left:3px solid #b42318;background:#fdf1f0;border-radius:6px">
          <tr><td style="padding:12px 16px;font:400 15px/1.55 Arial,Helvetica,sans-serif;color:${b.ink}"><strong>Reason:</strong> ${esc(p.reason)}</td></tr>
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
    ${reason}${steps}${codeBox}
    ${button}
    <tr><td style="padding:18px 40px 32px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-left:3px solid ${b.accent};background:#fbf7ec;border-radius:6px">
        <tr><td style="padding:12px 16px;font:400 13px/1.55 Arial,Helvetica,sans-serif;color:${b.ink}">🔒 ${esc(p.note)}</td></tr>
      </table>
    </td></tr>
  </table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
    <tr><td align="center" style="padding:20px 12px 0;font:400 12px/1.6 Arial,Helvetica,sans-serif;color:${b.muted}">
      ${esc(p.business)} · <a href="${esc(p.appUrl)}" style="color:${b.muted}">${esc(p.appUrl.replace(/^https?:\/\//, ""))}</a><br>${esc(p.footer ?? `You get this email because someone used this address on ${p.business}.`)}
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`;
}

export type CodePurpose = "signup" | "reset" | "signin" | "device" | "staff" | "verify";

const COPY: Record<CodePurpose, { subject: string; eyebrow: string; title: string; intro: string }> = {
  signup: { subject: "confirm your email", eyebrow: "Welcome", title: "Confirm your email", intro: "Enter this code to finish creating your account." },
  reset: { subject: "reset your password", eyebrow: "Password reset", title: "Reset your password", intro: "Enter this code to choose a new password." },
  signin: { subject: "your sign-in code", eyebrow: "Sign in", title: "Your sign-in code", intro: "Enter this code to finish signing in." },
  staff: { subject: "your staff sign-in code", eyebrow: "Staff sign-in", title: "Your sign-in code", intro: "Enter this code to continue signing in to Abiye. Then you enter the code from your authenticator app. If you did not just sign in, tell the technical team right away." },
  verify: { subject: "verify your email", eyebrow: "Verify your email", title: "Confirm this is your email", intro: "Enter this code in the app to verify your email address. Every account needs a verified email." },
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
  // The footer link is the Supabase project's Site URL, so the same templates work on every address (production and test).
  const base = { business: "Abiye", appUrl: "{{ .SiteURL }}" };
  const link = (type: string, next: string) => `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=${type}&next=${next}`;
  return [
    {
      file: "confirm.html", subject: "Confirm your Abiye account",
      html: brandedHtml({ ...base, preheader: "One tap to activate your Abiye account.", eyebrow: "Welcome", title: "Confirm your email",
        intro: ["Thanks for joining Abiye. Confirm your email address to activate your account."],
        button: { href: link("email", "/account"), label: "Confirm my email" },
        note: "The link works for 12 hours. Did not sign up? Ignore this email — no account is activated." }),
    },
    {
      file: "invite.html", subject: "You've been invited to Abiye",
      html: brandedHtml({ ...base, preheader: "Your Abiye account is ready — choose your password.", eyebrow: "Invitation", title: "You're invited to Abiye",
        intro: ["An account has been created for you.", "Choose your password to activate it."],
        button: { href: link("invite", "/account"), label: "Accept invitation" },
        note: "The link works for 12 hours and only once. Not expecting this? Ignore this email." }),
    },
    {
      file: "recovery.html", subject: "Reset your Abiye password",
      html: brandedHtml({ ...base, preheader: "Choose a new password for your Abiye account.", eyebrow: "Password reset", title: "Reset your password",
        intro: ["We received a request to reset your Abiye password.", "Tap the button to choose a new one."],
        button: { href: link("recovery", "/account/reset-password"), label: "Choose a new password" },
        note: "The link works for one hour and only once. Did not ask for it? Ignore this email — your password stays the same. Abiye staff will never ask for your password." }),
    },
    {
      file: "email_change.html", subject: "Confirm your new Abiye email",
      html: brandedHtml({ ...base, preheader: "Confirm the new email address for your Abiye account.", eyebrow: "Email change", title: "Confirm your new email",
        intro: ["We received a request to change the email of your Abiye account from {{ .Email }} to {{ .NewEmail }}.", "Tap the button to confirm the change."],
        button: { href: "{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email_change&next=/account", label: "Confirm new email" },
        note: "The link works for 12 hours and only once. Did not ask for this? Ignore this email — your email stays the same — and change your password." }),
    },
    {
      file: "magic_link.html", subject: "Your Abiye sign-in link",
      html: brandedHtml({ ...base, preheader: "One tap to sign in to Abiye.", eyebrow: "Sign in", title: "Your sign-in link",
        intro: ["Tap the button to sign in to your Abiye account. No password needed."],
        button: { href: link("email", "/account"), label: "Sign in to Abiye" },
        note: "The link works for one hour and only once. Did not ask for it? Ignore this email — nobody can sign in without it. Never forward it." }),
    },
  ];
}

export type ActivationApp = "customer" | "courier" | "business" | "staff";

/**
 * 0192: an account created by staff — one button to verify the email and choose a password (no temporary passwords).
 * `link` goes to /auth/confirm on the shop address with an invite / recovery token.
 */
export function buildActivationEmail(app: ActivationApp, p: { name?: string | null; link: string }, ctx: { business: string; appUrl: string }): BuiltEmail {
  const where = { customer: `the ${ctx.business} shop`, courier: `the ${ctx.business} courier app`, business: `the ${ctx.business} Business app`, staff: `the ${ctx.business} staff portal` }[app];
  const first = p.name?.trim() ? `${p.name.trim().split(/\s+/)[0]}, y` : "Y";
  const subject = `Activate your ${ctx.business} account`;
  const intro = [`${first}our account for ${where} is ready.`, "Activate it: confirm your email and choose your own password."];
  const note = `The link works for 12 hours and only once. If it has expired, ask ${ctx.business} to send a new one. ${ctx.business} staff will never ask for your password.`;
  const html = brandedHtml({
    business: ctx.business, appUrl: ctx.appUrl, preheader: "Confirm your email and choose your password.", eyebrow: "Activate your account",
    title: "Welcome to " + ctx.business, intro, button: { href: p.link, label: "Activate my account" }, note,
    footer: `You get this email because ${ctx.business} created an account with this address.`,
  });
  const text = `Welcome to ${ctx.business}\n\n${intro.join("\n")}\n\nActivate my account: ${p.link}\n\n${note}`;
  return { subject, html, text };
}

/** The identity check emails (0152, 0153): selfie / ID document approved or not accepted, in the account-email design. */
export function buildIdentityEmail(
  event: "customer_identity_approved" | "customer_identity_rejected",
  p: Record<string, unknown>,
  ctx: { business: string; appUrl: string; courierUrl?: string | null; businessUrl?: string | null },
): BuiltEmail {
  const selfie = p.part === "selfie";
  const what = selfie ? "selfie" : "ID document";
  const other = selfie ? "ID document" : "selfie";
  const first = typeof p.name === "string" && p.name.trim() ? `${p.name.trim().split(/\s+/)[0]}, ` : "";
  const app = p.app === "courier" ? "courier" : p.app === "shop" ? "shop" : "customer";
  const appName = app === "courier" ? "Abiye courier app" : app === "shop" ? "Abiye Business app" : "";
  const appBase = app === "courier" ? ctx.courierUrl : app === "shop" ? ctx.businessUrl : ctx.appUrl;
  const verifyPath = app === "courier" ? "/courier/verification" : app === "shop" ? "/business/verification" : "/account/verification";
  const homePath = app === "courier" ? "/courier" : app === "shop" ? "/business" : "/";
  const approved = event === "customer_identity_approved";
  const verified = approved && p.verified === true;
  const otherState: "done" | "waiting" | "todo" = verified ? "done" : p.other_status === "pending" ? "waiting" : p.other_status === "approved" ? "done" : "todo";
  const STATE_TEXT = { done: "Approved", waiting: "Checking", todo: "To send", failed: "Not accepted" } as const;
  const thisState: "done" | "failed" = approved ? "done" : "failed";
  type StepState = "done" | "waiting" | "todo" | "failed";
  const steps = ([
    { label: "Selfie", state: selfie ? thisState : otherState },
    { label: "ID document", state: selfie ? otherState : thisState },
  ] as { label: string; state: StepState }[])
    // The not-accepted email does not carry the other part's status: then only the refused part is listed.
    .filter((s) => approved || typeof p.other_status === "string" || s.state === "failed")
    .map((s) => ({ ...s, text: STATE_TEXT[s.state] }));

  let subject: string, eyebrow: string, title: string, intro: string[], label: string, path: string;
  if (verified) {
    subject = "Your identity is verified";
    eyebrow = "Identity verified";
    title = `${first}you're verified ✓`;
    intro = ["Your selfie and ID document are both approved.",
      app === "courier" ? "You can go on duty and take deliveries." : app === "shop" ? "You can use Abiye Business again." : "You can order again."];
    label = app === "courier" ? "Open the courier app" : app === "shop" ? "Open Abiye Business" : "Start shopping";
    path = homePath;
  } else if (approved) {
    subject = `Your ${what} is approved`;
    eyebrow = "Identity check";
    title = `${first}your ${what} is approved ✓`;
    intro = [otherState === "waiting" ? `We are still checking your ${other}. We will tell you when it is done.` : `One step left: send your ${other} to finish the check.`];
    label = otherState === "waiting" ? "See my verification" : `Send my ${other}`;
    path = verifyPath;
  } else {
    subject = `Your ${what} was not accepted`;
    eyebrow = "Identity check";
    title = `${first}we could not accept your ${what}`;
    intro = [`Please send a new ${what}.`, selfie
      ? "Use good light, look straight at the camera and keep your whole face inside the circle."
      : "Make sure the whole ID is in the photo, sharp and easy to read, with no glare."];
    label = `Send a new ${what}`;
    path = verifyPath;
  }
  // Couriers and shop users open their own app: a button when its address is known, else the app's name.
  const button = appBase ? { href: `${appBase}${path}`, label } : undefined;
  if (!button && appName) intro.push(`Open the ${appName}${approved ? "" : " and tap Verify"}.`);
  const reason = !approved && typeof p.note === "string" && p.note.trim() ? p.note.trim().slice(0, 500) : undefined;
  const note = `Only ${ctx.business}'s verification team sees your photos. ${ctx.business} staff will never ask for your password or codes. Questions? Use Help in the app.`;
  const html = brandedHtml({
    business: ctx.business, appUrl: ctx.appUrl, preheader: verified ? "Your selfie and ID document are approved." : intro[0],
    eyebrow, title, intro, steps, reason, button, note,
    footer: `You get this email because you asked ${ctx.business} to check your identity.`,
  });
  const text = [title, "", ...(reason ? [`Reason: ${reason}`, ""] : []), ...intro, "",
    ...steps.map((s) => `${s.label}: ${s.text}`), "", ...(button ? [`${button.label}: ${button.href}`, ""] : []), note, "", `${ctx.business} · ${ctx.appUrl}`].join("\n");
  return { subject, html, text };
}
