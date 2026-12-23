/**
 * 0176: The HR portal has its own password (same email) and its own sessions: signing in to HR does not sign the
 * admin portal out, and the other way round; the HR password opens only the HR portal.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/hr-password.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin, passMfa } = require("./_admin.cjs");
const { ensureCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const PW = "HrAdminSide2026x", HRPW = "HrPortalSide2026x";

async function hrForm(page, email, password) {
  await page.goto(`${B}/hr`);
  await page.waitForURL(/\/admin\/login/);
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.click("button[type=submit]");
}
const alive = async (page, path) => {
  await page.goto(`${B}${path}`);
  return !new URL(page.url()).pathname.startsWith("/admin/login");
};

(async () => {
  sql("delete from rate_limits where true");
  const mail = `hrpw-${RUN}@example.com`;
  const uid = await ensureCustomer(mail, PW);
  sql(`insert into profiles (id, full_name, role_id) values ('${uid}', 'HR Person ${RUN}', (select id from admin_roles where key = 'staff'))`);
  sql(`insert into profile_permissions (profile_id, permission_key, access) values ('${uid}', 'hr.manage', 'edit')`);

  const browser = await chromium.launch();
  const ctx = () => browser.newContext({ viewport: { width: 1360, height: 900 } }).then((c) => c.newPage());
  const admin = await ctx(), hr = await ctx(), admin2 = await ctx();
  try {
    // Admin portal: set the HR password
    await adminLogin(admin, B, mail, PW);
    await admin.goto(`${B}/admin/account`);
    check((await admin.locator("[data-testid=hr-password-state]").textContent()).includes("Not set"), "My account: HR password not set yet");
    const setPw = async (current, next) => {
      await admin.click("[data-testid=hr-password-open]");
      await admin.fill("#hr-current", current);
      await admin.fill("#hr-new", next);
      await admin.fill("#hr-confirm", next);
      await admin.click("[data-testid=hr-password-form] button[type=submit]");
    };
    await setPw("WrongPass2026x", HRPW);
    await admin.waitForSelector("[data-testid=hr-password-form] [role=alert]:has-text('admin password is not correct')");
    check(true, "needs the right admin password");
    await admin.fill("#hr-current", PW);
    await admin.fill("#hr-new", PW);
    await admin.fill("#hr-confirm", PW);
    await admin.click("[data-testid=hr-password-form] button[type=submit]");
    await admin.waitForSelector("[data-testid=hr-password-form] [role=alert]:has-text('different from your admin password')");
    check(true, "must differ from the admin password");
    await admin.fill("#hr-current", PW);
    await admin.fill("#hr-new", HRPW);
    await admin.fill("#hr-confirm", HRPW);
    await admin.click("[data-testid=hr-password-form] button[type=submit]");
    await admin.waitForSelector("text=HR password saved");
    check(true, "HR password saved");

    // HR portal: the admin password does not work there, the HR password does
    await hrForm(hr, mail, PW);
    check((await hr.locator("h1").textContent()).includes("Abiye HR"), "the HR sign-in page");
    await hr.waitForSelector("[role=alert]:has-text('Incorrect email or HR password')");
    check(true, "the admin password does not open the HR portal");
    await hrForm(hr, mail, HRPW);
    await hr.waitForURL(/\/admin\/mfa/);
    await passMfa(hr, mail);
    await hr.waitForURL(/\/hr$/);
    check(await hr.locator("[data-testid=hr-brand]").isVisible(), "the HR password + authenticator code open the HR portal");
    check(await alive(admin, "/admin/account"), "the admin portal session is still signed in");
    await hr.goto(`${B}/admin/orders`);
    check(new URL(hr.url()).pathname === "/hr", "the HR session cannot open the admin portal");

    // The admin session cannot open the HR portal without the HR password
    await admin.goto(`${B}/hr`);
    check(new URL(admin.url()).pathname === "/admin/login" && (await admin.locator("h1").textContent()).includes("Abiye HR"), "the admin session is asked for the HR password");

    // Signing in to the admin portal elsewhere ends the old admin session, not HR
    await adminLogin(admin2, B, mail, PW);
    check(!(await alive(admin, "/admin/account")), "a new admin sign-in ends the other admin session");
    check(await alive(hr, "/hr"), "…but the HR portal stays signed in");

    // Super Admin removes the HR password → HR portal signed out
    const owner = await ctx();
    await adminLogin(owner, B, OWNER.email, OWNER.password);
    await owner.goto(`${B}/admin/hr-portal`);
    const row = owner.locator(`[data-testid=hr-password-row]:has-text("HR Person ${RUN}")`);
    check(await row.count() === 1, "the Super Admin sees who has an HR password");
    await row.locator("[data-testid=hr-password-remove]").click();
    await owner.waitForSelector(`[data-testid=hr-password-row]:has-text("HR Person ${RUN}")`, { state: "detached" });
    check(!(await alive(hr, "/hr")), "removing it signs the HR portal out");
    check(await alive(admin2, "/admin/account"), "the admin portal stays signed in");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
    await hr.screenshot({ path: "/tmp/hrpw-hr.png" }).catch(() => {});
    await admin.screenshot({ path: "/tmp/hrpw-admin.png" }).catch(() => {});
  } finally {
    await browser.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(failed ? `\n${failed} failed` : `\nAll ${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
