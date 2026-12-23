/**
 * 0176 + 0180: HR and Service portals have their own passwords (same email) and their own sessions. Nobody sets their
 * own: a Super Admin / Engineering creates one on Admin → System → Portal sign-ins (shown once). 3 wrong passwords in
 * 10 minutes lock it (a ticket goes to the technical team); unlock / reset there.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/portal-access.smoke.cjs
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
const PW = "HrAdminSide2026x";

async function portalForm(page, path, email, password) {
  await page.goto(`${B}${path}`);
  await page.waitForURL(/\/admin\/login/);
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.click("button[type=submit]");
}
const alive = async (page, path) => {
  await page.goto(`${B}${path}`);
  return !new URL(page.url()).pathname.startsWith("/admin/login");
};
const toastText = async (page, text) => (await page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 })).innerText();

(async () => {
  sql("delete from rate_limits where true");
  const mail = `portal-${RUN}@example.com`;
  const uid = await ensureCustomer(mail, PW);
  sql(`insert into profiles (id, full_name, role_id) values ('${uid}', 'Portal Person ${RUN}', (select id from admin_roles where key = 'staff'))`);
  sql(`insert into profile_permissions (profile_id, permission_key, access) values ('${uid}', 'hr.manage', 'edit'), ('${uid}', 'internal_tickets.create', 'edit')`);

  const browser = await chromium.launch();
  const ctx = () => browser.newContext({ viewport: { width: 1360, height: 900 } }).then((c) => c.newPage());
  const admin = await ctx(), hr = await ctx(), admin2 = await ctx(), owner = await ctx(), svc = await ctx();
  for (const p of [owner]) p.on("dialog", (d) => d.accept());
  try {
    // Nobody sets their own portal password.
    await adminLogin(admin, B, mail, PW);
    await admin.goto(`${B}/admin/account`);
    check(await admin.locator("[data-testid=hr-password]").count() === 0, "My account: no HR password form");
    check((await admin.goto(`${B}/admin/portal-access`)).status() === 404, "staff cannot open Portal sign-ins");

    // Super Admin creates the HR password (shown once).
    await adminLogin(owner, B, OWNER.email, OWNER.password);
    await owner.goto(`${B}/admin/portal-access`);
    check(await owner.locator('aside a[href="/admin/portal-access"]').count() === 1, "System → Portal sign-ins in the menu");
    const row = owner.locator(`[data-testid=portal-row][data-email="${mail}"]`);
    await row.locator("[data-testid=portal-hr] button:has-text('Create password')").click();
    const msg = await toastText(owner, "New HR portal password");
    const hrpw = (msg.match(/password: (\S+) —/) ?? [])[1];
    check(!!hrpw && hrpw.length >= 18, "a new HR password is shown once");

    // HR portal: the admin password does not work there, the new HR password does
    await portalForm(hr, "/hr", mail, PW);
    await hr.waitForSelector("form [role=alert]:has-text('Incorrect email or HR password')");
    check(true, "the admin password does not open the HR portal");
    await portalForm(hr, "/hr", mail, hrpw);
    await hr.waitForURL(/\/admin\/mfa/);
    await passMfa(hr, mail);
    await hr.waitForURL(/\/hr(\/me)?$/);
    check(await hr.locator("[data-testid=hr-brand]").isVisible(), "the HR password + authenticator code open the HR portal");
    check(await alive(admin, "/admin/account"), "the admin portal session is still signed in");
    await hr.goto(`${B}/admin/orders`);
    check(new URL(hr.url()).pathname.startsWith("/hr"), "the HR session cannot open the admin portal");
    await admin.goto(`${B}/hr`);
    check(new URL(admin.url()).pathname === "/admin/login" && (await admin.locator("h1").textContent()).includes("Abiye HR"), "the admin session is asked for the HR password");

    // Service portal: its own password too.
    await row.locator("[data-testid=portal-service] button:has-text('Create password')").click();
    const smsg = await toastText(owner, "New Service portal password");
    const svpw = (smsg.match(/password: (\S+) —/) ?? [])[1];
    await portalForm(svc, "/service", mail, hrpw);
    await svc.waitForSelector("form [role=alert]:has-text('Incorrect email or Service portal password')");
    check(true, "the HR password does not open the service portal");
    await portalForm(svc, "/service", mail, svpw);
    await svc.waitForURL(/\/admin\/mfa/);
    await passMfa(svc, mail);
    await svc.waitForURL(/\/service$/);
    check(await alive(hr, "/hr"), "service sign-in keeps the HR portal signed in");
    check(await alive(admin, "/admin/account"), "…and the admin portal");

    // Signing in to the admin portal elsewhere ends the old admin session, not HR or service
    await adminLogin(admin2, B, mail, PW);
    check(!(await alive(admin, "/admin/account")), "a new admin sign-in ends the other admin session");
    check(await alive(hr, "/hr") && await alive(svc, "/service"), "…but the HR and service portals stay signed in");

    // 3 wrong HR passwords: locked, ticket for the technical team, signed out of HR
    const fresh = await ctx();
    for (let i = 1; i <= 3; i++) {
      await portalForm(fresh, "/hr", mail, `Wrong-${i}-pass`);
      await fresh.waitForSelector("form [role=alert]");
    }
    const lockText = await fresh.locator("[data-testid=portal-locked]").innerText();
    const ticket = (lockText.match(/REQ-\d{6}/) ?? [])[0];
    check(!!ticket && lockText.includes("locked after 3 wrong passwords") && lockText.includes("technical team"), `locked after 3 wrong passwords, ticket ${ticket}`);
    check(sql(`select count(*) from internal_tickets where number = '${ticket}' and kind = 'engineering' and requester_id = '${uid}'`) === "1", "the unlock ticket is in the Engineering queue");
    await portalForm(fresh, "/hr", mail, hrpw);
    await fresh.waitForSelector("[data-testid=portal-locked]");
    check(true, "even the right password is refused while locked");
    check(!(await alive(hr, "/hr")), "locking signs the HR portal out");
    check(await alive(svc, "/service"), "the service portal is not affected");

    // Owner unlocks → the same password works again; reset → only the new one works
    await owner.goto(`${B}/admin/portal-access?tab=locked`);
    check(await row.locator("[data-testid=portal-locked-badge]").count() === 1, "Portal sign-ins → Locked lists it");
    await row.locator("[data-testid=portal-hr] button:has-text('Unlock')").click();
    await toastText(owner, "unlocked");
    await portalForm(fresh, "/hr", mail, hrpw);
    await fresh.waitForURL(/\/admin\/mfa/);
    check(true, "unlocked: the same password works again");
    await owner.goto(`${B}/admin/portal-access`);
    await row.locator("[data-testid=portal-hr] button:has-text('Reset password')").click();
    const rmsg = await toastText(owner, "New HR portal password");
    const hrpw2 = (rmsg.match(/password: (\S+) —/) ?? [])[1];
    check(!!hrpw2 && hrpw2 !== hrpw, "reset gives a new password");
    const fresh2 = await ctx();
    await portalForm(fresh2, "/hr", mail, hrpw);
    await fresh2.waitForSelector("form [role=alert]:has-text('Incorrect email or HR password')");
    check(true, "the old password no longer works");

    // Remove the service sign-in → service portal signed out
    await owner.goto(`${B}/admin/portal-access`);
    await row.locator("[data-testid=portal-service] button:has-text('Remove')").click();
    await toastText(owner, "Service portal sign-in removed");
    check(!(await alive(svc, "/service")), "removing it signs the service portal out");
    check(await alive(admin2, "/admin/account"), "the admin portal stays signed in");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
    await owner.screenshot({ path: "/tmp/portal-owner.png" }).catch(() => {});
    await hr.screenshot({ path: "/tmp/portal-hr.png" }).catch(() => {});
  } finally {
    await browser.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(failed ? `\n${failed} failed` : `\nAll ${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
