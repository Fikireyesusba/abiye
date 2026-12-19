/**
 * App users (permission app_users.manage): customers / couriers / shop users with a read-only mirror of their app
 * and account management; an engineer given the permission by hand manages app users but never internal staff;
 * Permissions is for admins only and staff do not see their own permission set.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/app-users.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin } = require("./_admin.cjs");
const { ensureCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });

(async () => {
  sql("delete from rate_limits");
  const courierMail = `appcourier-${RUN}@example.com`;
  const courierId = await ensureCustomer(courierMail, "AppCourier2026x");
  sql(`insert into profiles (id, full_name, role_id) values ('${courierId}', 'App Courier ${RUN}', (select id from admin_roles where key = 'courier'))`);
  sql(`insert into courier_notifications (courier_id, kind, title) values ('${courierId}', 'payout', 'Hello ${RUN}')`);
  const custMail = `appcust-${RUN}@example.com`;
  const custId = await ensureCustomer(custMail, "AppCust2026x");
  const engMail = `appeng-${RUN}@example.com`;
  const engId = await ensureCustomer(engMail, "AppEng2026xx");
  sql(`insert into profiles (id, full_name, role_id) values ('${engId}', 'App Engineer ${RUN}', (select id from admin_roles where key = 'staff'))`);
  const b = await chromium.launch();
  try {
    // ---- Super Admin: App users + Permissions in the menu
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    o.on("dialog", (d) => d.accept());
    await adminLogin(o, B, OWNER.email, OWNER.password);
    check(await o.locator("aside a[href='/admin/app-users/customers']").count() === 1 && await o.locator("aside a[href='/admin/app-users/couriers']").count() === 1
      && await o.locator("aside a[href='/admin/app-users/shop-users']").count() === 1 && await o.locator("aside a[href='/admin/permissions']").count() === 1, "menu: Users → Customers, Couriers, Shop users; Permissions");
    await o.goto(`${B}/admin/app-users?tab=couriers&q=${encodeURIComponent(courierMail)}`);
    check(await o.locator("[data-testid=app-user-row]").count() === 1, "Couriers tab: search by email");
    await o.goto(`${B}/admin/app-users/${courierId}`);
    check((await o.locator("[data-testid=app-user-kind]").innerText()) === "Courier", "courier page");
    await o.goto(`${B}/admin/app-users/${courierId}?tab=notifications`);
    check((await o.locator("main").innerText()).includes(`Hello ${RUN}`), "mirror: the courier's notifications");
    await o.click("button:has-text('Mark all as read')");
    await toast(o, "marked as read");
    check(sql(`select count(*) from courier_notifications where courier_id = '${courierId}' and read_at is null`) === "0", "notifications marked read");
    // give the engineer the permission by hand (Permissions → Per person)
    await o.goto(`${B}/admin/permissions?tab=people`);
    const item = o.locator(`details[data-person="${engId}"]`);
    await item.locator("summary").click();
    await item.locator("form:has(input[name=perm]) [data-testid=edit-unlock]").click();
    await item.locator("input[name=perm][value='app_users.manage']").check();
    await item.locator("button:has-text('Save personal permissions')").click();
    await toast(o, "Personal permissions saved");
    check(sql(`select count(*) from profile_permissions where profile_id = '${engId}' and permission_key = 'app_users.manage'`) === "1", "App users given to one person by hand");
    check(await o.locator(`details[data-person="${courierId}"]`).count() === 0, "Permissions → Staff: no couriers listed");
    await o.goto(`${B}/admin/permissions?tab=external`);
    const ext = o.locator(`details[data-external="${courierId}"]`);
    await ext.locator("summary").click();
    const boxes = await ext.locator("input[name=perm]").evaluateAll((els) => els.map((el) => el.value));
    check(boxes.length > 0 && boxes.every((v) => v === "deliveries.own"), `Couriers & shops: a courier only sees courier permissions (${boxes.join(",")})`);
    await o.goto(`${B}/admin/permissions?tab=sets`);
    const cset = o.locator("details[data-role=courier]");
    await cset.locator("summary").click();
    const cboxes = await cset.locator("input[name=perm]").evaluateAll((els) => els.map((el) => el.value));
    const mset = o.locator("details[data-role=manager]");
    await mset.locator("summary").click();
    const mboxes = await mset.locator("input[name=perm]").evaluateAll((els) => els.map((el) => el.value));
    check(cboxes.join() === "deliveries.own" && !mboxes.includes("deliveries.own") && !mboxes.includes("partner.own") && mboxes.includes("orders.view_all"), "Permission sets: Courier set has only courier permissions; staff sets no courier / shop ones");

    // ---- the engineer: manages app users, not staff, and cannot see permissions
    const e = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    e.on("dialog", (d) => d.accept());
    await adminLogin(e, B, engMail, "AppEng2026xx");
    check((await e.goto(`${B}/admin/permissions`)).status() === 404 && (await e.goto(`${B}/admin/staff`)).status() === 404, "engineer: no Permissions, no Staff");
    await e.goto(`${B}/admin/account`);
    check(!(await e.locator("body").innerText()).includes(`App Engineer ${RUN} · Staff`) && !(await e.locator("header").innerText()).includes("Staff"), "engineer: does not see their own permission set");
    await e.goto(`${B}/admin/app-users/${courierId}?tab=duty`);
    await e.locator("form:has(input[name=zone]) [data-testid=edit-unlock]").click();
    await e.locator("input[name=zone]").first().check();
    await e.click("button:has-text('Save cities')");
    await toast(e, "Cities saved");
    check(sql(`select cardinality(available_zone_ids) from courier_profiles where profile_id = '${courierId}'`) === "1", "engineer: courier cities saved");
    await e.goto(`${B}/admin/app-users/${courierId}?tab=manage`);
    await e.click("button:has-text('Give a temporary password')");
    await e.waitForSelector("[role=status]:has-text('temporary password')");
    check(sql(`select count(*) from audit_logs where action = 'app_user_password_reset' and entity_id = '${courierId}' and actor_id = '${engId}'`) === "1", "engineer: temporary password, recorded under their name");
    await e.fill("textarea[name=reason]", "Left the company");
    await e.click("button:has-text('Deactivate account')");
    await toast(e, "Deactivated");
    check(sql(`select is_active from profiles where id = '${courierId}'`) === "f" && sql(`select banned_until > now() from auth.users where id = '${courierId}'`) === "t", "engineer: courier deactivated, sign-in blocked");
    await e.goto(`${B}/admin/app-users/${custId}?tab=wallet`);
    check(await e.locator("[data-testid=wallet-balance]").count() === 1, "engineer: customer wallet mirror");
    check((await e.goto(`${B}/admin/app-users/${sql("select id from auth.users where email = 'owner@abiye.local'")}`)).status() === 404, "engineer: internal staff are not app users");
    await e.goto(`${B}/admin/app-users/${courierId}?tab=manage`);
    await e.click("button:has-text('Delete account')");
    await e.waitForURL(/\/admin\/app-users\?deleted=1/);
    check(sql(`select removed_at is not null from profiles where id = '${courierId}'`) === "t", "engineer: courier without deliveries deleted");
  } catch (err) {
    check(false, `crashed: ${err.message.split("\n")[0]}`);
  } finally {
    await b.close();
    sql(`delete from profile_permissions where profile_id = '${engId}'; update profiles set is_active = false where id = '${engId}'`);
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
