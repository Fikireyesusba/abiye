/**
 * Admin help (top-right “Help”): opens the article of the page you are on, help center + search, screenshots,
 * and staff only see the help of the sections they can open.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/admin-help.smoke.cjs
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

(async () => {
  sql("delete from rate_limits where true");
  const b = await chromium.launch();
  let uid = null;
  try {
    const o = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await adminLogin(o, B, OWNER.email, OWNER.password);

    // ---- the Help button opens the article of the current section
    await o.goto(`${B}/admin/orders`);
    check(await o.locator("header [data-testid=help-button]").count() === 1, "Help button in the top bar");
    await o.click("header [data-testid=help-button]");
    await o.waitForURL(/\/admin\/help\/orders$/);
    check(await o.locator("[data-testid=help-article] h1:has-text('Orders')").count() === 1, "Help on Orders opens the Orders article");
    const shot = o.locator("[data-testid=help-shot]").first();
    await shot.scrollIntoViewIfNeeded();
    // lazy image: wait until it has loaded
    check(await shot.evaluate((i) => new Promise((r) => { const ok = () => r(i.naturalWidth > 600); if (i.complete && i.naturalWidth) ok(); else { i.addEventListener("load", ok); i.addEventListener("error", () => r(false)); } })),
      "the article shows its screenshot");
    await o.click("[data-testid=help-open-page]");
    await o.waitForURL(/\/admin\/orders$/);
    check(true, "“Open this page” goes back to the section");

    // a page below a section (an account page) → that section's article; an unknown page → the help center
    await o.goto(`${B}/admin/couriers?tab=map`);
    check((await o.getAttribute("header [data-testid=help-button]", "href")) === "/admin/help/couriers-delivery", "Couriers & delivery → its article");
    await o.goto(`${B}/admin/account`);
    check((await o.getAttribute("header [data-testid=help-button]", "href")) === "/admin/help/my-account", "My account → its article");
    await o.goto(`${B}/admin/help`);
    check((await o.getAttribute("header [data-testid=help-button]", "href")) === "/admin/help", "inside help → the help center");

    // ---- help center: groups, search, links between articles
    const all = await o.locator("[data-testid=help-article-link]").count();
    check(all >= 50, `the Super Admin sees every article (${all})`);
    const overviews = require("../../src/content/admin-help/manifest.json").filter((a) => a.group === "How it works").length;
    check(await o.locator("section[aria-label='How it works'] [data-testid=help-article-link]").count() === overviews, `“How it works” overviews first (${overviews})`);
    await o.fill("[data-testid=help-search]", "ring couriers within");
    await o.press("[data-testid=help-search]", "Enter");
    await o.waitForURL(/q=ring/);
    const found = await o.locator("[data-testid=help-article-link]").allInnerTexts();
    check(found.length > 0 && found.length < 6 && found.some((t) => t.includes("Couriers & delivery")), "search finds text inside articles");
    await o.goto(`${B}/admin/help/delivery-flow`);
    await o.click("[data-testid=help-body] a[href='/admin/help/couriers-delivery']");
    await o.waitForURL(/\/admin\/help\/couriers-delivery$/);
    check(await o.locator("[data-testid=help-shot]").count() === 3, "help links open other articles; Couriers & delivery has 3 screenshots");
    check((await o.goto(`${B}/admin/help/no-such-article`)).status() === 404, "unknown article → 404");
    check((await o.goto(`${B}/admin/help/screens/..%2F..%2Fmanifest`)).status() === 404, "screenshot route refuses odd names");

    // ---- staff with few permissions: only their sections, no screenshots of others
    const mail = `help-${RUN}@example.com`;
    uid = await ensureCustomer(mail, "HelpE2E2026x");
    sql(`insert into profiles (id, full_name, role_id) values ('${uid}', 'Help Person', (select id from admin_roles where key = 'staff'))`);
    const s = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await adminLogin(s, B, mail, "HelpE2E2026x");
    await s.goto(`${B}/admin/help`);
    const mine = await s.locator("[data-testid=help-article-link]").allInnerTexts();
    check(mine.some((t) => t.includes("Orders")) && mine.some((t) => t.includes("Dashboard")), "staff see the help of their sections");
    check(!mine.some((t) => t.includes("SMS verification") || t.includes("Permissions") || t.includes("Money:")), "staff do not see help of sections they cannot open");
    check((await s.goto(`${B}/admin/help/sms-verification`)).status() === 404, "Super Admin article → 404 for staff");
    check((await s.goto(`${B}/admin/help/screens/sms-verification`)).status() === 404, "Super Admin screenshot → 404 for staff");
    const ok = await s.goto(`${B}/admin/help/screens/orders-list`);
    check(ok.status() === 200 && ok.headers()["content-type"] === "image/jpeg" && /private/.test(ok.headers()["cache-control"] ?? ""), "their own screenshots load (private cache)");
    const anon = await (await b.newContext()).request.get(`${B}/admin/help/screens/orders-list`, { maxRedirects: 0 });
    check(anon.status() !== 200, "screenshots are not public");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    if (uid) sql(`delete from profiles where id = '${uid}'`);
    await b.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
