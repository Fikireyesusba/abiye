/**
 * 0181: 6-digit codes by email (and SMS once an SMS company is connected).
 *  - Customer: sign up with email → code → signed in; forgot password by email or by phone → code → new password.
 *  - Courier: password, then a code on a new phone (no authenticator); a remembered phone goes straight in; forgot
 *    password by phone → code → new password, every device signed out.
 *  - Orders, payments and deliveries: push only, no email.
 * Needs the test server with EMAIL_DEV_OUTBOX=/tmp/email-outbox.log (codes are read from there).
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/app-codes.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { lastCode } = require("./_admin.cjs");
const { ensureCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const digits = String(Date.now()).slice(-8);

(async () => {
  sql("delete from rate_limits where true; update sms_codes set ip_hash = null where ip_hash is not null"); // local: the per-network code limit
  sql("update sms_settings set enabled = false where id"); // SMS not connected: codes go by email
  const browser = await chromium.launch();
  const ctx = (opts = {}) => browser.newContext({ viewport: { width: 420, height: 900 }, ...opts }).then((c) => c.newPage());
  try {
    // ---- customer: sign up with email → code → signed in, email confirmed
    const mail = `codes.${RUN}@gmail.com`;
    const c = await ctx();
    await c.goto(`${B}/account/signup`);
    await c.fill("#fullName", `Code Customer ${RUN}`);
    await c.fill("#email", mail);
    await c.fill("#phone", `09${digits}`);
    await c.fill("#password", "CodeCust2026x");
    await c.fill("#confirm", "CodeCust2026x");
    await c.check("input[name=acceptTerms]");
    let since = Date.now();
    await c.click("form button[type=submit]");
    await c.waitForURL(/\/account\/verify/);
    check(await c.locator("[data-testid=sms-verify][data-channel=email][data-purpose=signup]").count() === 1
      && (await c.locator("main").innerText()).includes("co•••@gmail.com"), "sign-up: a code by email (address masked)");
    check(sql(`select email_confirmed_at is null from auth.users where email = '${mail}'`) === "t", "the account waits unconfirmed");
    const code = await lastCode(mail, since);
    const wrong = code === "000000" ? "111111" : "000000";
    await c.fill("[data-testid=sms-code]", wrong);
    await c.click("[data-testid=sms-submit]");
    await c.waitForSelector("[data-testid=sms-error]");
    check((await c.locator("[data-testid=sms-error]").innerText()).includes("4"), "a wrong code: tries left shown");
    await c.fill("[data-testid=sms-code]", code);
    await c.click("[data-testid=sms-submit]");
    await c.waitForURL((u) => !u.pathname.startsWith("/account/verify"), { timeout: 15000 });
    check(sql(`select email_confirmed_at is not null from auth.users where email = '${mail}'`) === "t", "the right code confirms the email and signs in");

    // ---- customer: forgot password by email → code → new password
    const r = await ctx();
    await r.goto(`${B}/account/forgot-password`);
    await r.fill("#email", mail);
    since = Date.now();
    await r.click("form button[type=submit]");
    await r.waitForURL(/\/account\/verify/);
    check(await r.locator("[data-testid=sms-verify][data-purpose=reset][data-channel=email]").count() === 1, "forgot password (email): a code by email");
    await r.fill("[data-testid=sms-code]", await lastCode(mail, since));
    await r.click("[data-testid=sms-submit]");
    await r.waitForURL(/\/account\/reset-password/);
    await r.fill("#password", "NewCodeCust2026x");
    await r.fill("#confirm", "NewCodeCust2026x");
    await r.click("form button[type=submit]");
    await r.waitForURL(/passwordChanged=1/);
    check(true, "the code opens “choose a new password”; saved");

    // ---- customer: forgot password by PHONE (no SMS company yet) → the code goes to the account's email
    const r2 = await ctx();
    await r2.goto(`${B}/account/forgot-password`);
    await r2.fill("#email", `09${digits}`);
    since = Date.now();
    await r2.click("form button[type=submit]");
    await r2.waitForURL(/\/account\/verify/);
    check(await r2.locator("[data-testid=sms-verify][data-purpose=reset][data-channel=email]").count() === 1, "forgot password (phone number): code to the account's email while SMS is not connected");
    check(!!(await lastCode(mail, since)), "…and it arrives");

    // ---- courier: password → code on a new phone → remembered phone goes straight in
    const cmail = `codes-courier-${RUN}@example.com`;
    const cphone = `+2517${digits}`;
    const cid = await ensureCustomer(cmail, "CodeCourier2026x");
    sql(`insert into profiles (id, full_name, role_id, phone) select '${cid}', 'Code Courier ${RUN}', id, '${cphone}' from admin_roles where key = 'courier'`);
    const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const k = await phoneCtx.newPage();
    const courierSignIn = async (page, pw) => {
      await page.goto(`${B}/admin/login?next=/courier`);
      await page.fill("#email", cmail);
      await page.fill("#password", pw);
      await page.click("button[type=submit]");
      await page.waitForURL((u) => !u.pathname.startsWith("/admin/login"), { timeout: 15000 });
    };
    since = Date.now();
    await courierSignIn(k, "CodeCourier2026x");
    check(new URL(k.url()).pathname === "/admin/mfa" && (await k.locator("h1").innerText()) === "Confirm it is you"
      && (await k.locator("[data-testid=mfa-intro]").innerText()).includes("co•••@example.com"), "courier: new phone → a 6-digit code by email (no authenticator)");
    check(await k.locator("text=authenticator").count() === 0, "no authenticator app mentioned");
    check((await k.goto(`${B}/courier`)) && new URL(k.url()).pathname !== "/courier", "the courier app stays closed before the code");
    await k.goto(`${B}/admin/mfa?next=/courier`);
    const kc = await lastCode(cmail, since);
    await k.fill("[data-testid=app-code-input]", kc === "000000" ? "111111" : "000000");
    await k.click("[data-testid=app-code-submit]");
    await k.waitForSelector("[data-testid=app-code-error]");
    check((await k.locator("[data-testid=app-code-error]").innerText()).includes("tries left"), "wrong code refused");
    await k.fill("[data-testid=app-code-input]", kc);
    await k.click("[data-testid=app-code-submit]");
    await k.waitForURL((u) => u.pathname.startsWith("/courier"), { timeout: 15000 }).catch(() => {});
    check(new URL(k.url()).pathname.startsWith("/courier"), "right code → the courier app");
    check(sql(`select count(*) from auth.mfa_factors where user_id = '${cid}'`) === "0", "no authenticator set up");
    // same phone again: remembered for 30 days
    await phoneCtx.clearCookies({ name: /^sb-/ });
    since = Date.now();
    await courierSignIn(k, "CodeCourier2026x");
    check(new URL(k.url()).pathname.startsWith("/courier"), "the same phone signs in with the password only (remembered)");
    // another phone: a code again
    const k2 = await ctx();
    await courierSignIn(k2, "CodeCourier2026x");
    check(new URL(k2.url()).pathname === "/admin/mfa", "another phone asks for a code again");

    // ---- courier: forgot password by phone → code (email) → new password, every device signed out
    const f = await ctx();
    await f.goto(`${B}/admin/password?by=code`);
    await f.fill("[data-testid=app-reset-who]", `07${digits}`);
    since = Date.now();
    await f.click("[data-testid=app-reset-send]");
    await f.waitForSelector("[data-testid=app-reset-code]");
    check((await f.locator("[data-testid=app-reset-code]").innerText()).includes("co•••@example.com"), "courier forgot password (phone): code sent to the account's email");
    await f.fill("[data-testid=app-reset-code-input]", await lastCode(cmail, since));
    await f.fill("#ar-new", "weakpassword");
    await f.fill("#ar-confirm", "weakpassword");
    await f.click("[data-testid=app-reset-save]");
    await f.waitForSelector("[data-testid=app-reset-error]");
    check((await f.locator("[data-testid=app-reset-error]").innerText()).includes("12 characters"), "a weak password is refused (the code is kept)");
    await f.fill("#ar-new", "NewCourierPass2026");
    await f.fill("#ar-confirm", "NewCourierPass2026");
    await f.click("[data-testid=app-reset-save]");
    await f.waitForSelector("[data-testid=app-reset-done]");
    check(sql(`select count(*) from auth.sessions where user_id = '${cid}'`) === "0", "new password saved, every device signed out");
    await k.goto(`${B}/courier`);
    check(new URL(k.url()).pathname.startsWith("/admin/login"), "the old phone session is gone");
    await courierSignIn(k, "NewCourierPass2026");
    check(new URL(k.url()).pathname.startsWith("/courier"), "signs in with the new password (phone still remembered)");
    check(sql(`select count(*) from audit_logs where action = 'password_reset_by_code' and entity_id = '${cid}'`) === "1", "Activity log: password reset by code");

    // ---- orders / payments / deliveries: push only
    const uid = sql(`select id from auth.users where email = '${mail}'`);
    sql(`select private.enqueue_customer_email('customer_order_confirmed', 'e2e-${RUN}', '${uid}', '{}'::jsonb);
         select private.enqueue_customer_email('customer_account_approved', 'e2e-acc-${RUN}', '${uid}', '{}'::jsonb);`);
    check(sql(`select count(*) from notifications_outbox where dedupe_key = 'e2e-${RUN}'`) === "0", "order status: no email queued");
    check(sql(`select count(*) from notifications_outbox where dedupe_key = 'e2e-acc-${RUN}' and channel = 'email'`) === "1", "account emails still go out");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
    for (const [i, p] of browser.contexts().flatMap((x) => x.pages()).entries()) await p.screenshot({ path: `/tmp/codes-${i}.png` }).catch(() => {});
  } finally {
    await browser.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(failed ? `\n${failed} failed` : `\nAll ${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
