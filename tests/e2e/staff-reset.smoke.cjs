/**
 * 0196: office staff forgot their password — work email → code by email → code + authenticator code + new password.
 * Unknown emails and app accounts get the same answer and no email. Without an authenticator the email code is enough.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/staff-reset.smoke.cjs
 */
const fs = require("fs");
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin, lastCode, load, nextCode, resetFactors } = require("./_admin.cjs");
const { ensureCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OUTBOX = process.env.EMAIL_DEV_OUTBOX ?? "/tmp/email-outbox.log";
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const sentTo = (to, since) => { try { return fs.readFileSync(OUTBOX, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).some((r) => Date.parse(r.at) >= since && r.to?.toLowerCase() === to); } catch { return false; } };

async function ask(page, email) {
  await page.goto(`${B}/admin/password`);
  await page.fill("[data-testid=staff-reset-email]", email);
  await page.click("[data-testid=staff-reset-send]");
  await page.waitForSelector("[data-testid=staff-reset-code]");
}
async function finish(page, code, totp, password) {
  await page.fill("[data-testid=staff-reset-code-input]", code);
  await page.fill("[data-testid=staff-reset-totp]", totp);
  await page.fill("[data-testid=staff-reset-password]", password);
  await page.fill("[data-testid=staff-reset-confirm]", password);
  const err = page.locator("[data-testid=staff-reset-error]");
  const before = (await err.count()) ? await err.textContent() : null;
  await page.click("[data-testid=staff-reset-save]");
  // only the new answer counts: Done, or an error different from the one before
  await page.waitForFunction((old) => !!document.querySelector("[data-testid=staff-reset-done]")
    || ((t) => t != null && t !== old)(document.querySelector("[data-testid=staff-reset-error]")?.textContent ?? null), before, { timeout: 20000 });
}
async function canSignIn(b, email, password) {
  const p = await (await b.newContext()).newPage();
  await p.goto(`${B}/admin/login`);
  await p.fill("#email", email);
  await p.fill("#password", password);
  await p.click("button[type=submit]");
  await p.waitForURL((u) => !u.pathname.startsWith("/admin/login"), { timeout: 10000 }).catch(() => {});
  return !new URL(p.url()).pathname.startsWith("/admin/login");
}

(async () => {
  sql("delete from rate_limits where true; delete from login_lockouts where true");
  const email = `reset-staff-${RUN}@example.com`;
  const id = await ensureCustomer(email, "OldStaffPass2026x");
  sql(`insert into profiles (id, full_name, role_id) values ('${id}', 'Reset Staff ${RUN}', (select id from admin_roles where key = 'staff'))
       on conflict (id) do update set role_id = excluded.role_id, is_active = true`);
  const b = await chromium.launch();
  try {
    // set up the authenticator by signing in once
    const s = await (await b.newContext()).newPage();
    await adminLogin(s, B, email, "OldStaffPass2026x");
    const secret = load()[email];
    check(!!secret, "staff account with an authenticator");

    // unknown email: same answer, no email
    const p = await (await b.newContext()).newPage();
    let since = Date.now();
    await ask(p, `nobody-${RUN}@example.com`);
    check((await p.locator("[data-testid=staff-reset-code]").innerText()).includes("If nobody-"), "unknown email: the same neutral answer");
    await new Promise((r) => setTimeout(r, 1500));
    check(!sentTo(`nobody-${RUN}@example.com`, since), "unknown email: nothing sent");

    // staff: code by email; wrong authenticator code refused (password unchanged)
    since = Date.now();
    await ask(p, email);
    const code = await lastCode(email, since);
    check(/^\d{6}$/.test(code), "staff: a 6-digit code arrives by email");
    await finish(p, code, "000000", "NewStaffPass2026x");
    check((await p.locator("[data-testid=staff-reset-error]").innerText()).includes("not correct"), "wrong authenticator code: refused");
    await finish(p, code, "", "NewStaffPass2026x");
    check((await p.locator("[data-testid=staff-reset-error]").innerText()).includes("from your authenticator app"), "authenticator code required when set up");
    await finish(p, code, await nextCode(email, secret), "NewStaffPass2026x");
    check(await p.locator("[data-testid=staff-reset-done]").count() === 1, "right email code + authenticator code: password changed");
    check(sql(`select count(*) from auth.sessions where user_id = '${id}'`) === "0", "signed out on every device");
    check(sql(`select count(*) from audit_logs where action = 'password_reset_by_code' and entity_id = '${id}'`) === "1", "Activity log: password reset by code");
    check(!(await canSignIn(b, email, "OldStaffPass2026x")), "old password no longer works");
    check(await canSignIn(b, email, "NewStaffPass2026x"), "new password works");

    // no authenticator yet (never finished setting it up): the email code alone
    resetFactors(email);
    sql("delete from rate_limits where true");
    const q = await (await b.newContext()).newPage();
    since = Date.now();
    await ask(q, email);
    await finish(q, await lastCode(email, since), "", "ThirdStaffPass2026x");
    check(await q.locator("[data-testid=staff-reset-done]").count() === 1, "no authenticator set up: the email code is enough");

    // the other form is still there
    await q.goto(`${B}/admin/password`);
    await q.click("[data-testid=password-switch]");
    await q.waitForURL(/by=staff/);
    check(await q.locator("#pc-current").count() === 1, "\"Know your password?\" opens the change-with-current-password form");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    await b.close();
    sql(`update profiles set is_active = false where id = '${id}'`);
  }
  console.log(results.join("\n"));
  const failed = results.filter((x) => x.startsWith("FAIL")).length;
  console.log(failed ? `${failed} FAILED` : `${results.length}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
