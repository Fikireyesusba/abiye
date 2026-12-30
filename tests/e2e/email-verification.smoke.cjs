/**
 * 0192: every account verifies an email once; accounts made by staff get an activation email.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/email-verification.smoke.cjs
 */
const fs = require("fs");
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin, lastCode } = require("./_admin.cjs");
const { ensureCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const OUTBOX = process.env.EMAIL_DEV_OUTBOX ?? "/tmp/email-outbox.log";
async function lastEmail(to, since) {
  for (let i = 0; i < 60; i++) {
    const rows = (() => { try { return fs.readFileSync(OUTBOX, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } })()
      .filter((r) => r.to?.toLowerCase() === to.toLowerCase() && Date.parse(r.at) >= since - 1000);
    if (rows.length) return rows[rows.length - 1];
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no email to ${to}`);
}

(async () => {
  const RUN = Date.now();
  const b = await chromium.launch();
  try {
    // ---- an existing customer account that never verified its email
    const custEmail = `verify.${RUN}@gmail.com`;
    const custId = await ensureCustomer(custEmail, "VerifyE2E2026x", { emailVerified: false });
    const c = await (await b.newContext()).newPage();
    await c.goto(`${B}/account/login`);
    await c.fill("#email", custEmail);
    await c.fill("#password", "VerifyE2E2026x");
    await c.click("form button[type=submit]");
    await c.waitForSelector("[data-testid=email-check-gate]", { timeout: 15000 });
    check((await c.locator("[data-testid=email-check-address]").innerText()) === custEmail && await c.locator("header").count() === 0,
      "existing customer: only the verify-email screen, with their sign-in email");
    await c.goto(`${B}/account/orders`);
    check(await c.locator("[data-testid=email-check-gate]").count() === 1, "every page shows the screen until verified");
    const since = Date.now();
    await c.click("[data-testid=email-check-send]");
    await c.waitForSelector("[data-testid=email-check-code]");
    const mail = await lastEmail(custEmail, since);
    check(/verify your email/i.test(mail.subject), "code email: “verify your email”");
    await c.fill("[data-testid=email-check-code]", await lastCode(custEmail, since));
    await c.click("[data-testid=email-check-confirm]");
    await c.waitForSelector("[data-testid=email-check-gate]", { state: "detached", timeout: 15000 });
    check(sql(`select email from email_verifications where user_id = '${custId}'`) === custEmail, "right code: verified, the app opens");
    // A changed sign-in email must be verified again.
    sql(`update auth.users set email = 'changed.${RUN}@gmail.com' where id = '${custId}'`);
    await c.reload();
    check(await c.locator("[data-testid=email-check-gate]").count() === 1, "new sign-in email: asked again");
    sql(`update auth.users set email = '${custEmail}' where id = '${custId}'`);

    // ---- staff add a courier: activation email, no temporary password
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    o.on("dialog", (x) => x.accept());
    await adminLogin(o, B, OWNER.email, OWNER.password);
    const courierEmail = `courier.act.${RUN}@gmail.com`;
    await o.goto(`${B}/admin/app-users/couriers?tab=add`);
    await o.fill("input[name=fullName]", "Activation Courier");
    await o.fill("input[name=email]", courierEmail);
    const sentAt = Date.now();
    await o.click("button:has-text('Create account')");
    await o.waitForSelector("[role=status]:has-text('activation email')");
    check(!(await o.locator("[role=status]").innerText()).includes("Temporary password"), "admin: no temporary password shown");
    const act = await lastEmail(courierEmail, sentAt);
    const link = /https?:\/\/\S+\/auth\/confirm\?\S+/.exec(act.text)?.[0];
    check(/Activate your/i.test(act.subject) && !!link && link.includes("app=courier"), "activation email with a one-time link for the courier app");
    const courierId = sql(`select id from auth.users where email = '${courierEmail}'`);
    check(sql(`select coalesce(encrypted_password, '') = '' and email_confirmed_at is null from auth.users where id = '${courierId}'`) === "t", "account waits: no password, email not confirmed");
    const a = await (await b.newContext()).newPage();
    await a.goto(link.replace(/^https?:\/\/[^/]+/, B));
    await a.waitForURL(/\/account\/reset-password\?activate=courier/, { timeout: 15000 });
    check(await a.locator("[data-testid=activate-intro]").count() === 1, "link: “Activate your account” — choose a password");
    check(sql(`select email from email_verifications where user_id = '${courierId}'`) === courierEmail, "following the link verified the email");
    await a.fill("#password", "Courier2026Own!");
    await a.fill("#confirm", "Courier2026Own!");
    await a.click("form button[type=submit]");
    await a.waitForURL(/\/admin\/login\?activated=1/, { timeout: 15000 });
    check(true, "password chosen: on to the courier app's sign-in");
    // The link works once.
    const again = await (await b.newContext()).newPage();
    await again.goto(link.replace(/^https?:\/\/[^/]+/, B));
    await again.waitForURL(/\/account\/login\?error=link/, { timeout: 15000 });
    check(true, "the activation link works only once");
    // Send a new activation email from the courier's page.
    await o.goto(`${B}/admin/app-users/${courierId}?tab=manage`);
    const resentAt = Date.now();
    await o.click("button:has-text('Send activation email')");

    await o.waitForSelector(`[role=status]:has-text('Activation email sent')`);
    check(/Activate your/i.test((await lastEmail(courierEmail, resentAt)).subject), "admin: a new activation email on request");
  } finally {
    await b.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(failed ? `${failed} FAILED` : `${results.length}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(results.join("\n")); console.error(e); process.exit(1); });
