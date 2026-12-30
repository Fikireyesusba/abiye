/**
 * Phone accounts (no SMS yet): sign up with +251 phone + password (no email), "Under verification" until approved,
 * sign in with the phone, forgot password → contact us, staff give a temporary password → customer must change it.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/phone-accounts.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin, lastCode } = require("./_admin.cjs");
const { uniquePhone } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);

(async () => {
  sql("delete from rate_limits");
  const local = uniquePhone();              // 09XXXXXXXX
  const canonical = `+251${local.slice(1)}`;
  const b = await chromium.launch();
  try {
    // ---- sign up with the phone
    const c = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await c.goto(`${B}/account/signup`);
    await c.locator("label:has([data-testid=signup-phone])").click();
    check(await c.locator("#email").count() === 0 && await c.locator("[data-testid=phone-signup-hint]").count() === 1, "Phone option: no email field, explains the check by our team");
    await c.fill("#fullName", "Phone Customer");
    await c.fill("#phone", local.slice(1));
    await c.fill("#password", "Phone2026pass");
    await c.fill("#confirm", "Phone2026pass");
    await c.check("input[name=acceptTerms]"); await c.check("input[name=acceptPrivacy]");
    await c.click("form button[type=submit]");
    await c.waitForURL((u) => u.pathname === "/", { timeout: 20000 });
    // 0192: a phone account adds an email and verifies it before anything else.
    await c.waitForSelector("[data-testid=email-check-gate]");
    check(await c.locator("[data-testid=email-check-email]").count() === 1 && await c.locator("header").count() === 0, "phone account: only the add-email screen (no app)");
    const contact = `phone.${Date.now()}@gmail.com`;
    await c.fill("[data-testid=email-check-email]", "someone@yahoo.com");
    await c.click("[data-testid=email-check-send]");
    await c.waitForSelector("[data-testid=email-check-error]");
    check((await c.locator("[data-testid=email-check-error]").innerText()).includes("Gmail"), "non-Gmail contact email refused");
    const since = Date.now();
    await c.fill("[data-testid=email-check-email]", contact);
    await c.click("[data-testid=email-check-send]");
    await c.waitForSelector("[data-testid=email-check-code]");
    const code = await lastCode(contact, since);
    await c.fill("[data-testid=email-check-code]", code === "000000" ? "111111" : "000000");
    await c.click("[data-testid=email-check-confirm]");
    await c.waitForSelector("[data-testid=email-check-error]:has-text('Wrong code')");
    check(true, "wrong code: refused, tries left shown");
    await c.fill("[data-testid=email-check-code]", code);
    await c.click("[data-testid=email-check-confirm]");
    await c.waitForSelector("[data-testid=account-pending]", { timeout: 15000 });
    check(sql(`select email from email_verifications v join customer_accounts a on a.id = v.user_id where a.phone = '${canonical}'`) === contact,
      "right code: contact email verified, the app opens");
    check(await c.locator("[data-testid=account-pending]").count() === 1, "signed in at once (main page), account “Under verification”");
    await c.goto(`${B}/account/details`);
    const uid = sql(`select id from customer_accounts where phone = '${canonical}'`);
    check(!!uid && sql(`select email from auth.users where id = '${uid}'`).endsWith("@phone.abiye.invalid")
      && sql(`select approval_status from customer_accounts where id = '${uid}'`) === "pending", "phone account created (no email), waiting for approval");
    check((await c.locator("main").innerText()).includes(`+251 ${local.slice(1, 3)}`) && !(await c.content()).includes("phone.abiye.invalid"),
      "the account page shows the phone, never the hidden login address");
    // the same phone cannot sign up again
    const d = await (await b.newContext()).newPage();
    await d.goto(`${B}/account/signup`);
    await d.locator("label:has([data-testid=signup-phone])").click();
    await d.fill("#fullName", "Copy Cat");
    await d.fill("#phone", local);
    await d.fill("#password", "Copy2026pass");
    await d.fill("#confirm", "Copy2026pass");
    await d.check("input[name=acceptTerms]"); await d.check("input[name=acceptPrivacy]");
    await d.click("form button[type=submit]");
    await d.waitForSelector("form [role=alert]");
    check((await d.locator("form [role=alert]").innerText()).includes("already used"), "same phone again: refused");

    // ---- sign in with the phone (any format)
    sql(`select approve_invited_customer('${uid}')`);
    const e = await (await b.newContext()).newPage();
    await e.goto(`${B}/account/login`);
    await e.fill("#email", `+251 ${local.slice(1, 3)} ${local.slice(3, 6)} ${local.slice(6)}`);
    await e.fill("#password", "Phone2026pass");
    await e.click("form button[type=submit]");
    await e.waitForURL((u) => !u.pathname.startsWith("/account/login"), { timeout: 15000 });
    check(true, "sign in with the phone number and password");
    await e.goto(`${B}/account/login`);
    // ---- forgot password with a phone → contact us
    const f = await (await b.newContext()).newPage();
    await f.goto(`${B}/account/forgot-password`);
    await f.fill("#email", local);
    await f.click("form button[type=submit]");
    await f.waitForSelector("[data-testid=phone-reset]");
    check(true, "forgot password with a phone: told to contact us for a temporary password");

    // ---- staff: temporary password
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    o.on("dialog", (x) => x.accept());
    await adminLogin(o, B, OWNER.email, OWNER.password);
    await o.goto(`${B}/admin/customers/${uid}`);
    check(await o.locator("[data-testid=phone-account]").count() === 1, "admin: shown as a phone account (no email)");
    await o.goto(`${B}/admin/app-users/${uid}?tab=manage`);
    await o.click("button:has-text('Give a temporary password')");
    await o.waitForSelector("[role=status]:has-text('Temporary password')");
    const temp = (await o.locator("[role=status]:has-text('Temporary password')").innerText()).match(/\n([a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4})\n/)?.[1];
    check(!!temp && sql(`select count(*) from audit_logs where action = 'temporary_password_set' and entity_id = '${uid}'`) === "1", "staff see the temporary password once; recorded in the Activity log");
    const g = await (await b.newContext()).newPage();
    await g.goto(`${B}/account/login`);
    await g.fill("#email", local);
    await g.fill("#password", "Phone2026pass");
    await g.click("form button[type=submit]");
    await g.waitForSelector("form [role=alert]");
    check(true, "the old password no longer works");
    await g.fill("#password", temp ?? "");
    await g.click("form button[type=submit]");
    await g.waitForURL(/\/account\/reset-password\?temporary=1/, { timeout: 15000 });
    check(await g.locator("[data-testid=temporary-password]").count() === 1, "temporary password: asked to choose a new one at once");
    await g.fill("#password", "MyOwn2026pass");
    await g.fill("#confirm", "MyOwn2026pass");
    await g.click("form button[type=submit]");
    await g.waitForURL(/passwordChanged=1/, { timeout: 15000 });
    check(sql(`select coalesce(raw_user_meta_data->>'must_change_password', 'none') from auth.users where id = '${uid}'`) === "none", "new password saved; no longer forced to change");
  } catch (err) {
    check(false, `crashed: ${err.message.split("\n")[0]}`);
  } finally {
    await b.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
