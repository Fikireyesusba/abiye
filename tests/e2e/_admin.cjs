/**
 * Admin sign-in for browser tests, including the two-step login.
 * Generates authenticator (TOTP, RFC 6238) codes exactly like a phone app.
 * First sign-in of an account sets up the authenticator; the secret is kept in
 * a temp file so later runs reuse it. LOCAL Supabase only.
 */
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execSync } = require("child_process");

if (!/127\.0\.0\.1|localhost/.test(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "")) throw new Error("Local Supabase only");
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const STORE = path.join(os.tmpdir(), "abiye-e2e-totp.json");
const load = () => { try { return JSON.parse(fs.readFileSync(STORE, "utf8")); } catch { return {}; } };
const save = (s) => fs.writeFileSync(STORE, JSON.stringify(s));

function base32(secret) {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secret.replace(/=+$/, "").toUpperCase()) bits += A.indexOf(c).toString(2).padStart(5, "0");
  return Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
}
function totp(secret, counter) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac("sha1", base32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}
/** A fresh code; never reuses the time window of this account's previous code. */
async function nextCode(email, secret) {
  const s = load();
  let counter = Math.floor(Date.now() / 30000);
  if (s[`${email}:last`] >= counter) {
    await new Promise((r) => setTimeout(r, (counter + 1) * 30000 - Date.now() + 500));
    counter = Math.floor(Date.now() / 30000);
  }
  save({ ...load(), [`${email}:last`]: counter });
  return totp(secret, counter);
}

/** Remove an account's authenticator (forces set-up at next sign-in). */
function resetFactors(email) {
  execSync(`psql -Atq "${DB}"`, { input: `delete from auth.mfa_factors where user_id = (select id from auth.users where email = '${email.replace(/'/g, "''")}')` });
  const s = load();
  delete s[email];
  save(s);
}

/** Password + authenticator code. Ends on the page after sign-in. */
async function adminLogin(page, base, email, password, next = "") {
  await page.goto(`${base}/admin/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.click("button[type=submit]");
  await page.waitForURL((u) => !u.pathname.startsWith("/admin/login"), { timeout: 15000 });
  await passMfa(page, email);
}

/** HR and Service portals (0176, 0180): give the account a known portal password (local database only) and clear any lock. */
const HR_PASSWORD = "LocalHrPortal2026";
const SERVICE_PASSWORD = "LocalServicePortal2026";
function setPortalPassword(email, portal, password) {
  const e = email.replace(/'/g, "''"), p = password.replace(/'/g, "''");
  execSync(`psql -Atq "${DB}"`, { input: `insert into private.portal_passwords (profile_id, portal, password_hash) select id, '${portal}', extensions.crypt('${p}', extensions.gen_salt('bf', 4)) from auth.users where email = '${e}'
    on conflict (profile_id, portal) do update set password_hash = excluded.password_hash, set_at = now(), locked_at = null, locked_ticket = null;
    delete from private.portal_login_failures where profile_id = (select id from auth.users where email = '${e}');` });
}
const setHrPassword = (email, password = HR_PASSWORD) => setPortalPassword(email, "hr", password);
const setServicePassword = (email, password = SERVICE_PASSWORD) => setPortalPassword(email, "service", password);
/** Sign in to the HR portal: same email, the HR password, then the authenticator code. */
async function hrLogin(page, base, email, password = HR_PASSWORD) {
  setHrPassword(email, password);
  await adminLogin(page, base, email, password, "/hr");
}
/** Sign in to the Service portal (0180): same email, the service portal password, then the authenticator code. The
 *  admin password is ignored (kept so callers can pass the same arguments as adminLogin). */
async function serviceLogin(page, base, email, _adminPassword, next = "/service") {
  setServicePassword(email);
  await adminLogin(page, base, email, SERVICE_PASSWORD, next.startsWith("/service") ? next : "/service");
}

/**
 * The newest 6-digit code sent to this email (or the account's phone) since `sinceMs`, from the local outboxes the
 * test server writes (EMAIL_DEV_OUTBOX / SMS_DEV_OUTBOX). Waits up to 15 s.
 */
// Test servers a suite starts itself (spawn with ...process.env) write their codes to the same file.
process.env.EMAIL_DEV_OUTBOX ??= "/tmp/email-outbox.log";
const EMAIL_OUTBOX = process.env.EMAIL_DEV_OUTBOX;
const SMS_OUTBOX = process.env.SMS_DEV_OUTBOX ?? "/tmp/sms-outbox.log";
async function lastCode(target, sinceMs = 0) {
  const phone = target.includes("@")
    ? execSync(`psql -Atq "${DB}"`, { input: `select coalesce((select p.phone from profiles p join auth.users u on u.id = p.id where lower(u.email) = lower('${target.replace(/'/g, "''")}')), (select c.phone from customer_accounts c join auth.users u on u.id = c.id where lower(u.email) = lower('${target.replace(/'/g, "''")}')), '')` }).toString().trim()
    : target;
  for (let i = 0; i < 60; i++) {
    const rows = [EMAIL_OUTBOX, SMS_OUTBOX].flatMap((f) => { try { return fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } })
      .filter((r) => Date.parse(r.at) >= sinceMs - 1000 && (r.to?.toLowerCase() === target.toLowerCase() || (phone && r.to === phone)))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const m = rows.length ? /(?:Your code|Abiye code): (\d{6})/.exec(rows[rows.length - 1].text) : null;
    if (m) return m[1];
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no code sent to ${target}`);
}

async function passMfa(page, email) {
  if (!new URL(page.url()).pathname.startsWith("/admin/mfa")) return;
  // Office staff (0186): first the 6-digit code sent to the work email, then the authenticator.
  if (await page.locator("[data-testid=staff-code]").count()) {
    const since = Date.now() - 60000;
    if (!(await page.locator("[data-testid=staff-code-input]").count())) {
      await page.click("[data-testid=staff-code-send]");
      await page.waitForSelector("[data-testid=staff-code-input]");
    }
    await page.fill("[data-testid=staff-code-input]", await lastCode(email, since));
    await page.click("[data-testid=staff-code-submit]");
    await page.waitForFunction(() => !document.querySelector("[data-testid=staff-code]") || !location.pathname.startsWith("/admin/mfa"), null, { timeout: 15000 });
    if (!new URL(page.url()).pathname.startsWith("/admin/mfa")) return;
  }
  // Couriers and shop users (0181): a 6-digit code by email / SMS on a new phone, no authenticator.
  if (await page.locator("[data-testid=app-code]").count()) {
    const since = Date.now() - 60000;
    if (!(await page.locator("[data-testid=app-code-input]").count())) {
      await page.click("[data-testid=app-code-send]");
      await page.waitForSelector("[data-testid=app-code-input]");
    }
    await page.fill("[data-testid=app-code-input]", await lastCode(email, since));
    await page.click("[data-testid=app-code-submit]");
    await page.waitForURL((u) => !u.pathname.startsWith("/admin/mfa"), { timeout: 15000 });
    return;
  }
  let secret = load()[email];
  if (await page.locator("#code").count() && !secret) {
    // Verified authenticator from an earlier run whose secret is unknown: start over.
    resetFactors(email);
    await page.reload();
  }
  if (await page.locator("button:has-text('Set up two-step login')").count()) {
    await page.click("button:has-text('Set up two-step login')");
    await page.click("summary:has-text('Enter this key instead')");
    secret = (await page.locator("p.select-all").textContent()).trim();
    save({ ...load(), [email]: secret });
  }
  await page.fill("#code", await nextCode(email, secret));
  await page.click("form button[type=submit]");
  await page.waitForURL((u) => !u.pathname.startsWith("/admin/mfa"), { timeout: 15000 });
}

/** Saved-information forms are read-only until "Edit" is clicked: unlock the form that holds `field`. */
async function edit(page, field) {
  await page.locator(`form:has(${field}) [data-testid=edit-unlock]`).first().click();
}

/** Menu counts load just after the page: wait for them. */
const badgesReady = (page) => page.waitForSelector("html[data-badges=ready]", { state: "attached", timeout: 20000 });

module.exports = { lastCode, load, badgesReady, edit, adminLogin, hrLogin, serviceLogin, setHrPassword, setServicePassword, setPortalPassword, HR_PASSWORD, SERVICE_PASSWORD, passMfa, nextCode, resetFactors, totp };
