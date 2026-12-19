/**
 * Owner document 19.12, part 4: an Excel export for every feature, grouped like the admin menu on Reports → Excel exports,
 * plus "everything about one account / one shop" (Super Admin with two-step login only).
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/feature-exports.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const ExcelJS = require("exceljs");
const { adminLogin } = require("./_admin.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);

async function download(page, testid) {
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click(`[data-testid="${testid}"]`)]);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(await dl.path());
  return { wb, name: dl.suggestedFilename() };
}
const headers = (ws) => (ws.getRow(1).values || []).slice(1).map(String);

(async () => {
  sql("delete from rate_limits where true");
  const started = sql("select now()");
  const ownerMember = sql(`select a.member_id from customer_accounts a join auth.users u on u.id = a.id where u.email = '${OWNER.email}'`);
  const b = await chromium.launch();
  try {
    const anon = await (await b.newContext()).newPage();
    const r = await anon.request.get(`${B}/admin/exports/feature?kind=shops`, { maxRedirects: 0 });
    check(!String(r.headers()["content-type"] ?? "").includes("spreadsheet"), "signed out: no feature export");
    const r2 = await anon.request.get(`${B}/admin/exports/account?member=${ownerMember}`, { maxRedirects: 0 });
    check(!String(r2.headers()["content-type"] ?? "").includes("spreadsheet"), "signed out: no account export");

    const o = await (await b.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 1000 } })).newPage();
    await adminLogin(o, B, OWNER.email, OWNER.password);
    await o.goto(`${B}/admin/exports`);
    for (const g of ["Sales & orders", "Users", "Products", "Shops & marketplace", "Delivery", "Finance", "Staff tools", "Support", "Security", "System"]) {
      check(await o.locator(`[data-testid="exports-group-${g}"]`).count() === 1, `group "${g}" shown`);
    }
    check(await o.locator('[data-testid="exports-group-Users"] [data-testid="export-Shops"]').count() === 1
      && await o.locator('[data-testid="exports-group-Users"] [data-testid="export-Customers"]').count() === 1, "Users group holds Customers and Shops");
    check(await o.locator("[data-testid^=export-]").count() >= 40, "an export for every feature");

    const want = {
      Shops: ["Shop", "Commission"],
      Couriers: ["User ID"],
      Staff: ["User ID", "Role"],
      "Shop users": ["User ID", "Shop"],
      Categories: [],
      Permissions: [],
      "Security events": [],
      "Order feedback": ["Sent", "Order", "User ID", "Stars"],
      "Delivery prices": [],
      "Promotion codes": [],
    };
    for (const [title, cols] of Object.entries(want)) {
      await o.goto(`${B}/admin/exports`);
      const { wb, name } = await download(o, `export-${title}`);
      const ws = wb.worksheets[0];
      const h = headers(ws);
      check(wb.worksheets.length === 1 && ws.name === title.slice(0, 31) && h.length > 0 && cols.every((c) => h.some((x) => x.startsWith(c))),
        `${title}: one sheet with its columns (${h.slice(0, 4).join(", ")}…) → ${name}`);
      if (title === "Security events") check(!h.some((x) => /ip/i.test(x)), "security events have no IP addresses");
      if (title === "Shops") check(ws.rowCount > 1, "shops export has rows");
    }

    // ---- everything about one account (the owner's own staff account) and one shop
    await o.goto(`${B}/admin/exports`);
    await o.fill("[data-testid=export-account-member]", ownerMember);
    const acc = await download(o, "export-account");
    const names = acc.wb.worksheets.map((w) => w.name);
    check(names.includes("Profile") && names.includes("Permissions") && names.includes("Sign-ins") && names.includes("Activity"), `account workbook: ${names.join(", ")}`);
    check(acc.name.startsWith(`account-${ownerMember}`), "account file named after the User ID");
    check(acc.wb.worksheets.every((w) => w.name.length <= 31 && headers(w).length > 0), "every sheet has a header row");

    await o.goto(`${B}/admin/exports`);
    const shopId = await o.locator("[data-testid=export-shop-select] option:not([disabled])").first().getAttribute("value");
    await o.selectOption("[data-testid=export-shop-select]", shopId);
    const shop = await download(o, "export-shop");
    const sn = shop.wb.worksheets.map((w) => w.name);
    check(["Shop", "Team", "Products", "Orders", "Earnings", "Promotions", "Customer feedback", "Documents", "Activity"].every((n) => sn.includes(n)), `shop workbook: ${sn.join(", ")}`);

    const bad = await o.request.get(`${B}/admin/exports/account?member=000000`);
    check(bad.status() === 404, "unknown User ID → not found");
    const unknown = await o.request.get(`${B}/admin/exports/feature?kind=nope`);
    check(unknown.status() === 404, "unknown export kind → not found");

    check(Number(sql(`select count(*) from audit_logs where action in ('export_shops', 'export_order_feedback', 'export_account') and created_at >= '${started}'`)) >= 4,
      "feature and account exports recorded in the activity log");
    check(sql(`select count(*) from audit_logs where action = 'export_account' and metadata->>'member' = '${ownerMember}' and created_at >= '${started}'`) === "1", "account export records the User ID");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    await b.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((x) => x.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
