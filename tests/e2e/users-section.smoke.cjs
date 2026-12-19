/**
 * Users section (owner document 19.12, part 2): the Users menu group in order, one list per account type with
 * account status tabs and "Add new", shops with Payments / Billing / Documents tabs, Payouts due, Expiring documents,
 * Marketplace (commission) and Vehicles, and the old addresses redirecting to the new ones.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/users-section.smoke.cjs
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
const path = (page) => new URL(page.url()).pathname + new URL(page.url()).search;

(async () => {
  sql("delete from rate_limits");
  const activeId = await ensureCustomer(`usersec-a-${RUN}@example.com`, "UsersSec2026x");
  const offId = await ensureCustomer(`usersec-d-${RUN}@example.com`, "UsersSec2026x");
  for (const [id, on] of [[activeId, true], [offId, false]]) {
    sql(`insert into profiles (id, full_name, role_id, is_active) values ('${id}', 'UsersSec ${RUN} ${on ? "On" : "Off"}', (select id from admin_roles where key = 'courier'), ${on})`);
  }
  const shopId = sql("select id from partner_shops where id <> private.house_shop_id() order by created_at limit 1");
  const vehicleId = sql("select id from vehicles order by created_at limit 1");
  sql(`insert into documents (vehicle_id, kind, title, file_path, mime, size_bytes, expires_on) values ('${vehicleId}', 'other', 'UsersSec doc ${RUN}', 'vehicle/${vehicleId}/' || gen_random_uuid() || '.pdf', 'application/pdf', 10, current_date + 20)`);
  const b = await chromium.launch();
  try {
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    await adminLogin(o, B, OWNER.email, OWNER.password);

    // ---- Menu: the Users group, in the owner's order
    const users = await o.locator("aside a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    const want = ["/admin/app-users/customers", "/admin/staff", "/admin/app-users/couriers", "/admin/partners", "/admin/app-users/shop-users", "/admin/approvals", "/admin/finance", "/admin/documents"];
    const at = want.map((h) => users.indexOf(h));
    check(at.every((i, k) => i >= 0 && (k === 0 || i > at[k - 1])), `menu: Users → ${want.join(", ")} in order`);
    check(users.includes("/admin/marketplace") && users.includes("/admin/vehicles"), "menu: Marketplace (commission) and Vehicles");
    check(!users.includes("/admin/billing") && !users.includes("/admin/hr") && !users.includes("/admin/app-users") && !users.includes("/admin/in-store"), "menu: no Billing, HR, App users or In-store sale");

    // ---- Couriers: account status tabs
    await o.goto(`${B}/admin/app-users/couriers?tab=active&q=${encodeURIComponent(`UsersSec ${RUN}`)}`);
    let names = await o.locator("[data-testid=app-user-row]").allInnerTexts();
    check(names.length === 1 && names[0].includes("On"), "Couriers → Active: only the active courier");
    await o.goto(`${B}/admin/app-users/couriers?tab=deactivated&q=${encodeURIComponent(`UsersSec ${RUN}`)}`);
    names = await o.locator("[data-testid=app-user-row]").allInnerTexts();
    check(names.length === 1 && names[0].includes("Off"), "Couriers → Deactivated: only the deactivated courier");
    await o.goto(`${B}/admin/app-users/couriers?tab=all&q=${encodeURIComponent(`UsersSec ${RUN}`)}`);
    check(await o.locator("[data-testid=app-user-row]").count() === 2, "Couriers → All: both");
    await o.goto(`${B}/admin/app-users/couriers?tab=add`);
    check(await o.locator("input[name=fullName]").count() === 1 && await o.locator("input[name=kind][value=courier]").count() === 1, "Couriers → Add new: courier form");
    await o.goto(`${B}/admin/app-users/shop-users?tab=add`);
    check(await o.locator("input[name=kind][value=shop]").count() === 1, "Shop users → Add new: shop user form");
    await o.goto(`${B}/admin/app-users/customers?tab=add`);
    check(await o.locator("#invite-email").count() === 1, "Customers → Add new: invite form");
    await o.goto(`${B}/admin/app-users/${activeId}?tab=earnings`);
    check((await o.locator("main").innerText()).includes("Earnings & payments"), "courier account: Earnings & payments tab");

    // ---- Shops: one page with Payments / Billing / Documents
    await o.goto(`${B}/admin/partners/${shopId}?tab=payments`);
    check(await o.locator("[data-testid=shop-payments]").count() === 1, "shop → Payments tab: what is due and the bank account");
    await o.goto(`${B}/admin/partners/${shopId}?tab=billing`);
    check(await o.locator("[data-testid=licence-price]").count() > 0, "shop → Billing tab: commission & licences");
    await o.goto(`${B}/admin/partners/${shopId}?tab=documents`);
    check(await o.locator("[data-testid=shop-documents]").count() === 1 && await o.locator("[data-testid=shop-legal-summary]").count() === 1, "shop → Documents tab: licence summary and documents");

    // ---- Payouts due, Expiring documents, Marketplace, Vehicles
    await o.goto(`${B}/admin/finance`);
    check(await o.locator("[data-testid=finance-filter]").count() === 1, "Payouts due: only those with something due (Show everyone link)");
    await o.goto(`${B}/admin/documents?days=30`);
    const row = o.locator("[data-testid=expiring-row]", { hasText: `UsersSec doc ${RUN}` });
    check(await row.count() === 1 && (await row.locator("a").getAttribute("href")) === `/admin/vehicles/${vehicleId}`, "Expiring documents: a vehicle's document opens the vehicle");
    await o.goto(`${B}/admin/marketplace`);
    check((await o.locator("main").innerText()).toLowerCase().includes("commission"), "Marketplace (commission) page");
    await o.goto(`${B}/admin/vehicles`);
    check(await o.locator("[data-testid=vehicle-row]").count() > 0, "Vehicles page lists vehicles");

    // ---- Old addresses
    const redirects = [
      ["/admin/billing", "/admin/partners"],
      [`/admin/billing/${shopId}`, `/admin/partners/${shopId}?tab=billing`],
      ["/admin/partners?tab=marketplace", "/admin/marketplace"],
      ["/admin/documents?tab=vehicles", "/admin/vehicles"],
      [`/admin/documents/vehicles/${vehicleId}`, `/admin/vehicles/${vehicleId}`],
      ["/admin/app-users?tab=couriers", "/admin/app-users/couriers"],
      ["/admin/customers", "/admin/app-users/customers"],
      ["/admin/in-store", "/admin/orders"],
    ];
    for (const [from, to] of redirects) {
      await o.goto(`${B}${from}`);
      check(path(o).startsWith(to), `old address ${from} → ${to} (got ${path(o)})`);
    }
  } finally {
    await b.close();
    sql(`delete from documents where title = 'UsersSec doc ${RUN}'`);
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); console.log(results.join("\n")); process.exit(1); });
