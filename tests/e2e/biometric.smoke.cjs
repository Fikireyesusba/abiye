/**
 * Biometric login (fingerprint / face) in the Courier and Business apps, with Chrome's virtual fingerprint reader.
 * Settings → Biometric login saves a key on the phone; the next sign-in asks for it instead of the 6-digit code.
 * The test server must run with BIOMETRIC_LOGIN=on (Vercel setting; without it the switch is hidden).
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/biometric.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin, passMfa } = require("./_admin.cjs");
const { ensureCustomer } = require("./_customer.cjs");

const BASE = process.env.E2E_BASE ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });
const keys = (id) => sql(`select count(*) from auth.mfa_factors where user_id = '${id}' and factor_type = 'webauthn' and status = 'verified'`);

/** A phone: its own browser storage and a built-in fingerprint reader (`uv` = the fingerprint matches). */
async function phone(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  const uv = (ok) => cdp.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: ok });
  return { ctx, page, uv };
}

/** Wait until the app (Courier / Business) opened; false when it did not within 20 s. */
const landed = (page, prefix) => page.waitForURL((u) => u.pathname.startsWith(prefix), { timeout: 20000 }).then(() => true, () => false);

async function password(page, email, pw) {
  // more sign-ins (and emailed codes) than a real person gets in 15 minutes
  sql("delete from rate_limits where true; update sms_codes set created_at = created_at - interval '1 day', ip_hash = null where email like 'bio%'");
  await page.goto(`${BASE}/admin/login`);
  await page.fill("#email", email);
  await page.fill("#password", pw);
  await page.click("button[type=submit]");
  await page.waitForURL((u) => u.pathname.startsWith("/admin/mfa"), { timeout: 15000 });
}

// Parked: couriers and shop users sign in with email or phone number + password only, so there is no step for the
// fingerprint yet. The fingerprint setup stays in place to be linked up later; run this again once it is.
if (!process.env.BIOMETRIC_E2E) { console.log("skipped: fingerprint sign-in is parked (set BIOMETRIC_E2E=1 to run)\n\n0/0 passed"); process.exit(0); }

(async () => {
  sql("delete from rate_limits where true");
  const email = `bio-${RUN}@example.com`;
  const pw = "CourierBio2026x";
  const id = await ensureCustomer(email, pw);
  sql(`insert into profiles (id, full_name, role_id) select '${id}', 'Bio Courier', id from admin_roles where key = 'courier'`);
  const browser = await chromium.launch();
  try {
    // Phone A: password + code (first time), then Settings → Biometric login on.
    const a = await phone(browser);
    await adminLogin(a.page, BASE, email, pw);
    await a.page.goto(`${BASE}/courier/settings`);
    const box = a.page.locator("[data-testid=biometric-login]");
    await box.waitFor({ timeout: 15000 });
    check((await box.getAttribute("data-state")) === "off", "Courier Settings shows Biometric login, off");
    await a.page.click("[data-testid=biometric-switch]");
    await toast(a.page, "Biometric login on for this phone");
    check((await box.getAttribute("data-state")) === "on", "turned on with the phone's fingerprint");
    check(keys(id) === "1", "one fingerprint key saved for the courier");
    check(sql(`select count(*) from security_events where user_id = '${id}' and metadata->>'method' = 'biometric' and metadata ? 'added'`) === "1", "turning it on is in the security log");

    // Next sign-in on phone A: password, then the fingerprint (asked straight away) instead of the code.
    await a.ctx.clearCookies();
    await password(a.page, email, pw);
    check(await landed(a.page, "/courier"), `fingerprint signs in without the 6-digit code (${new URL(a.page.url()).pathname})`);
    check(sql(`select count(*) from security_events where user_id = '${id}' and kind = 'admin_login_success' and metadata->>'method' = 'biometric' and not metadata ? 'added'`) === "1", "biometric sign-in recorded");

    // Fingerprint does not match: an error, then the 6-digit code still works.
    await a.ctx.clearCookies();
    await a.uv(false);
    await password(a.page, email, pw);
    await a.page.waitForSelector("[data-testid=mfa-biometric] [role=alert]", { timeout: 20000 });
    check(new URL(a.page.url()).pathname.startsWith("/admin/mfa"), "a fingerprint that does not match does not sign in");
    await a.page.click("[data-testid=mfa-use-code]");
    await passMfa(a.page, email); // 0181: the 6-digit code by email / SMS (no authenticator)
    check(await landed(a.page, "/courier"), "Use the 6-digit code instead still works");
    await a.uv(true);

    // Phone B (no key saved on it): the code as before; then its own key.
    const b = await phone(browser);
    await password(b.page, email, pw);
    await b.page.waitForSelector("[data-testid=app-code]", { timeout: 15000 });
    check(await b.page.locator("[data-testid=mfa-biometric]").count() === 0, "another phone is not offered phone A's fingerprint");
    await passMfa(b.page, email);
    await landed(b.page, "/courier");
    await b.page.goto(`${BASE}/courier/settings`);
    await b.page.click("[data-testid=biometric-switch]");
    await toast(b.page, "It is off on your other phone");
    check(keys(id) === "1", "phone B (signed in with a code): the fingerprint moves to phone B (0181)");
    // Phone A: its key is gone; a code again (its remembered-phone cookie was cleared above).
    await a.ctx.clearCookies();
    await password(a.page, email, pw);
    await a.page.waitForSelector("[data-testid=app-code]", { timeout: 15000 });
    check(await a.page.locator("[data-testid=mfa-biometric]").count() === 0, "phone A: no fingerprint any more, a code instead");
    await passMfa(a.page, email);
    await landed(a.page, "/courier");
    // A signed in with a code too: turning it on there moves it back to A.
    await a.page.goto(`${BASE}/courier/settings`);
    await a.page.click("[data-testid=biometric-switch]");
    await toast(a.page, "Biometric login on for this phone");
    check(keys(id) === "1", "one phone with a fingerprint at a time");

    // Turn off on phone A: its key is deleted; the next sign-in asks for the code.
    await a.page.click("[data-testid=biometric-switch]");
    await toast(a.page, "Biometric login off for this phone");
    check(keys(id) === "0" && (await a.page.locator("[data-testid=biometric-login]").getAttribute("data-state")) === "off", "turned off: key deleted");
    await a.ctx.clearCookies();
    await password(a.page, email, pw);
    await a.page.waitForSelector("[data-testid=app-code]", { timeout: 15000 });
    check(await a.page.locator("[data-testid=mfa-biometric]").count() === 0, "after turning off, the code is asked again");

    // Business app: the same switch in Settings.
    sql("delete from rate_limits where true");
    const pEmail = `biop-${RUN}@example.com`;
    const pId = await ensureCustomer(pEmail, "PartnerBio2026x");
    sql(`insert into profiles (id, full_name, role_id) select '${pId}', 'Bio Partner', id from admin_roles where key = 'partner'`);
    const shopId = sql(`insert into partner_shops (name, zone_id, address_line, phone, sells, is_pickup, commission_pct)
      values ('Bio Shop ${RUN}', '40000000-0000-0000-0000-000000000001', 'Bole 78', '+251911000078', false, true, 10) returning id`);
    sql(`insert into partner_staff (profile_id, shop_id, is_owner) values ('${pId}', '${shopId}', true)`);
    const c = await phone(browser);
    await adminLogin(c.page, BASE, pEmail, "PartnerBio2026x").catch(async (e) => { console.log("partner login:", c.page.url(), (await c.page.locator("[role=alert], main").first().innerText().catch(() => "")).slice(0, 300)); throw e; });
    await c.page.goto(`${BASE}/business/settings`);
    await c.page.waitForSelector("[data-testid=biometric-login]", { timeout: 15000 });
    await c.page.click("[data-testid=biometric-switch]");
    await toast(c.page, "Biometric login on for this phone");
    check(keys(pId) === "1", "Business app: Biometric login on");
    await c.ctx.clearCookies();
    await password(c.page, pEmail, "PartnerBio2026x");
    check(await landed(c.page, "/business"), "Business app: fingerprint signs in");

    // Office staff (not Courier / Business): the fingerprint is never offered, even with a key.
    sql(`update profiles set role_id = (select id from admin_roles where key = 'manager') where id = '${pId}'`);
    await c.ctx.clearCookies();
    await password(c.page, pEmail, "PartnerBio2026x");
    await c.page.waitForSelector("#code, button:has-text('Set up two-step login')", { timeout: 15000 });
    check(await c.page.locator("[data-testid=mfa-biometric]").count() === 0 && await c.page.locator("[data-testid=app-code]").count() === 0,
      "office staff: the authenticator only (no fingerprint, no emailed code)");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    await browser.close();
    sql(`delete from auth.mfa_factors where factor_type = 'webauthn' and user_id in (select id from auth.users where email like 'bio%-${RUN}@example.com')`);
  }
  for (const r of results) console.log(r);
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
