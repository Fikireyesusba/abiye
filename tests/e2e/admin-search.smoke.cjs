/**
 * Top-bar search (pages & features, products, people, orders, User ID), menu groups, and every product has a shop (0125).
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/admin-search.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin } = require("./_admin.cjs");
const { ensureCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";

(async () => {
  sql("delete from rate_limits");
  const b = await chromium.launch();
  try {
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    o.on("dialog", (d) => d.accept());
    await adminLogin(o, B, OWNER.email, OWNER.password);

    // ---- menu groups: shop sections together, headings fold
    const shopGroup = o.locator("aside [data-nav-group='Shops & marketplace']");
    const usersGroup = o.locator("aside [data-nav-group='Users']");
    check(await usersGroup.locator("a[href='/admin/partners']").count() === 1 && await usersGroup.locator("a[href='/admin/finance']").count() === 1
      && await shopGroup.locator("a[href='/admin/product-approvals']").count() === 1 && await shopGroup.locator("a[href='/admin/marketplace']").count() === 1
      && await o.locator("aside a[href='/admin/billing']").count() === 0, "menu: Shops and Payouts due under Users; Product approvals and Marketplace together; no Billing");
    await o.click("aside [data-nav-heading='System']");
    check(await o.locator("aside [data-nav-group='System'] a").count() === 0, "menu: a group folds away");
    await o.click("aside [data-nav-heading='System']");
    check(await o.locator("aside a[href='/admin/settings']").count() === 1, "menu: and opens again");

    // ---- top search: a feature
    await o.fill("#admin-search", "bank account");
    await o.press("#admin-search", "Enter");
    await o.waitForURL(/\/admin\/search\?q=bank/);
    check(await o.locator("[data-testid=search-places] a[href='/admin/settings?tab=banks']").count() === 1, "search: finds a feature (Bank accounts)");

    // ---- a product, with its shop
    const sku = sql("select sku from products where status = 'active' and shop_id = (select id from partner_shops where is_house) order by sku limit 1");
    await o.goto(`${B}/admin/search?q=${encodeURIComponent(sku)}`);
    const prod = await o.locator("[data-testid=search-products]").innerText();
    check(prod.includes(sku) && prod.includes("own store"), "search: product by SKU, shown with its shop");

    // ---- a customer by email and by User ID; an order by number
    const mail = `srch.${RUN}@gmail.com`;
    await ensureCustomer(mail, "SearchCust2026xx");
    await o.goto(`${B}/admin/search?q=${encodeURIComponent(mail)}`);
    check((await o.locator("[data-testid=search-customers]").innerText()).includes(mail), "search: customer by email");
    const mid = sql(`select a.member_id from customer_accounts a join auth.users u on u.id = a.id where u.email = '${mail}'`);
    await o.goto(`${B}/admin/search?q=${mid}`);
    check(await o.locator(`[data-testid=search-user-id][href='/admin/users/${mid}']`).count() === 1, "search: User ID opens the person");
    const order = sql("select order_number from orders order by created_at desc limit 1");
    if (order) {
      await o.goto(`${B}/admin/search?q=${encodeURIComponent(order)}`);
      check((await o.locator("[data-testid=search-orders]").innerText()).includes(order), "search: order by number");
    } else check(true, "search: (no orders yet to look up)");
    await o.goto(`${B}/admin/search?q=zzqq${RUN}`);
    check(await o.locator("[data-testid=search-empty]").count() === 1, "search: nothing found");

    // ---- every product has a shop
    check(sql("select count(*) from products where shop_id is null") === "0", "no product without a shop");
    await o.goto(`${B}/admin/products`);
    const shops = await o.locator("[data-testid=product-shop]").allInnerTexts();
    check(shops.length > 0 && shops.every((t) => t.trim() && t.trim() !== "—"), "Products list: every product shows its shop");
    await o.goto(`${B}/admin/partners`);
    check(!(await o.locator("main").innerText()).includes("Abiye own store"), "the Abiye house shop is not listed as a partner shop");
    await o.goto(`${B}/products/${sql(`select slug from products where sku = '${sku}'`)}`);
    check(await o.locator("main h1").count() === 1, "shop: Abiye's own product still for sale");
  } finally {
    await b.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
