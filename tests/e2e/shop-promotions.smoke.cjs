/**
 * Shop promotions (owner document 19.12, part 3): the shop owner creates a promo code for the shop's products in the
 * Business app → Abiye rejects (with a reason) → the owner corrects it → Abiye approves → a customer uses it at
 * checkout → the discount comes off the shop's share → the owner ends it.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/shop-promotions.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin, badgesReady } = require("./_admin.cjs");
const { ensureCustomer, loginCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const CODE = `SP${RUN.toUpperCase()}`;
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });
const ADDIS = "40000000-0000-0000-0000-000000000001";
const inTen = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);

(async () => {
  sql("delete from rate_limits; update website_settings set value = value || '{\"selling\": true}' where key = 'marketplace'");
  const shopName = `Promo Shop ${RUN}`;
  const shop = sql(`insert into partner_shops (name, zone_id, address_line, phone, sells, is_pickup, commission_pct)
    values ('${shopName}', '${ADDIS}', 'Bole road 9', '+251911000888', true, false, 10) returning id`);
  const ownerEmail = `promo-owner-${RUN}@example.com`;
  const owner = await ensureCustomer(ownerEmail, "PromoE2E2026xx");
  sql(`insert into profiles (id, full_name, role_id) select '${owner}', 'Promo Owner ${RUN}', id from admin_roles where key = 'partner'`);
  sql(`insert into partner_staff (profile_id, shop_id, is_owner) values ('${owner}', '${shop}', true)`);
  const pid = sql(`insert into products (slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status, shop_id, review_status, approved_at)
    select 'promo-${RUN}', 'FB-P${RUN}', 'Promo lamp ${RUN}', 'Promo lamp ${RUN}', category_id, 1000, 5, 'active', '${shop}', 'approved', now()
      from products where sku = 'SMP-CH-001' returning id`);
  const email = `promo-buyer-${RUN}@example.com`;
  const cust = await ensureCustomer(email, "PromoE2E2026xx");
  sql(`update customer_accounts set full_name = 'Buyer ${RUN}', phone = '+2519' || lpad((floor(random() * 100000000))::bigint::text, 8, '0'), default_zone_id = '${ADDIS}' where id = '${cust}'`);

  const b = await chromium.launch();
  try {
    // ---- shop owner: new promotion
    const s = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    s.on("dialog", (d) => d.accept());
    await adminLogin(s, B, ownerEmail, "PromoE2E2026xx", "/business");
    await s.goto(`${B}/business/products`);
    await s.click("[data-testid=promotions-link]");
    await s.waitForURL(/\/business\/products\/promotions$/);
    const f = s.locator("[data-testid=shop-promo-form]");
    await f.locator("input[name=title]").fill(`Lamp days ${RUN}`);
    await f.locator("input[name=code]").fill(CODE.toLowerCase());
    await f.locator("input[name=discount_value]").fill("20");
    await f.locator("input[name=ends_on]").fill(inTen);
    await f.locator("button[type=submit]").click();
    await toast(s, "Sent to Abiye for approval");
    const row = () => s.locator(`[data-testid=shop-promo-row][data-code="${CODE}"]`);
    await s.reload();
    check((await row().locator("[data-testid=shop-promo-status]").innerText()) === "Waiting for approval", "Business app: new code waits for approval (stored in capitals)");
    check(sql(`select review_status || '/' || is_active || '/' || discount_value from promotions where code = '${CODE}'`) === "pending/false/20.00", "database: pending, not active");

    // ---- Abiye: badge, reject with a reason
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    await adminLogin(o, B, OWNER.email, OWNER.password);
    await o.goto(`${B}/admin/promotions?tab=shops`);
    await badgesReady(o);
    const nav = o.locator("aside a[href='/admin/promotions']");
    check(/\d/.test(await nav.innerText()) && /shop promotions waiting for approval/.test(await nav.getAttribute("title") ?? ""), "menu: Promotions shows a badge for codes waiting");
    const ar = o.locator(`[data-testid=admin-shop-promo][data-code="${CODE}"]`);
    check((await ar.innerText()).includes(shopName) && (await ar.locator("[data-testid=admin-shop-promo-status]").innerText()) === "Waiting for approval", "Promotions → Shop promotions: the shop's code with its shop");
    await ar.locator("input[name=note]").fill("Please make it 15% at most");
    await ar.locator("button:has-text('Reject')").click();
    await toast(o, "Rejected");
    check(sql(`select review_status || '/' || review_note from promotions where code = '${CODE}'`) === "rejected/Please make it 15% at most", "rejected with the reason");
    await o.goto(`${B}/admin/promotions`);
    check(!(await o.locator("main").innerText()).includes(CODE), "the Promotions tab lists only Abiye's own codes");

    // ---- shop owner: sees the reason, corrects, sends again
    await s.reload();
    check((await row().locator("[data-testid=shop-promo-reason]").innerText()).includes("15% at most"), "Business app: the shop sees why");
    await row().locator("summary:has-text('Change and send again')").click();
    await row().locator("input[name=discount_value]").fill("15");
    await row().locator("button:has-text('Send for approval')").click();
    await toast(s, "Sent to Abiye for approval");
    check(sql(`select review_status || '/' || discount_value from promotions where code = '${CODE}'`) === "pending/15.00", "corrected (15%) and waiting again");

    // ---- Abiye approves
    await o.goto(`${B}/admin/promotions?tab=shops`);
    await ar.locator("button:has-text('Approve')").click();
    await toast(o, "Approved");
    await o.reload();
    check((await ar.locator("[data-testid=admin-shop-promo-status]").innerText()) === "Live", "approved: Live");
    await o.goto(`${B}/admin/partners/${shop}?tab=promotions`);
    check((await o.locator(`[data-testid=admin-shop-promo][data-code="${CODE}"] [data-testid=admin-shop-promo-status]`).innerText()) === "Live",
      "Shops → the shop → Promotions tab: the shop's code, Live");

    // ---- customer uses the code: 15% off 1000 = 150, paid by the shop
    const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await loginCustomer(p, B, email, "PromoE2E2026xx", "/");
    await p.evaluate((id) => localStorage.setItem("cart:v1", JSON.stringify([{ type: "product", productId: id, quantity: 1 }])), pid);
    await p.goto(`${B}/checkout`);
    await p.waitForSelector("text=Order summary");
    await p.waitForSelector("[data-testid=collect-option]");
    await p.locator("[data-testid=collect-option] input").check();
    await p.fill("#promo", CODE.toLowerCase());
    await p.click("button:has-text('Apply')");
    await p.waitForSelector(`text=code ${CODE} applied`, { timeout: 20000 });
    check(true, "checkout: the shop's code is applied");
    await p.check("label:has-text('I agree') input[type=checkbox]");
    await p.click("button[type=submit]");
    await p.waitForURL(/\/order-success\//, { timeout: 20000 });
    const oid = p.url().split("/order-success/")[1].split("?")[0];
    check(sql(`select discount_etb || '/' || total_etb from orders where id = '${oid}'`) === "150.00/850.00", "order: 150 ETB off, total 850");
    check(sql(`select discount_etb || '/' || commission_etb || '/' || payout_etb from order_shop_parts where order_id = '${oid}'`) === "150.00/85.00/765.00",
      "the shop pays the discount: commission 10% of 850 = 85, shop gets 765");

    // ---- shop: the order shows its promotion; uses counted; end the code
    sql(`update orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = '${oid}'`);
    await s.goto(`${B}/business`);
    const part = s.locator("[data-testid=shop-part]").filter({ hasText: `Promo lamp ${RUN}` });
    await part.first().waitFor({ timeout: 20000 }).catch(() => {});
    check((await part.locator("[data-testid=part-discount]").innerText().catch(() => "")).includes("150"), "Business app order: “− 150 ETB your promotion”");
    await s.goto(`${B}/business/products/promotions`);
    check((await row().innerText()).includes("used 1"), "Business app: used 1");
    await row().locator("[data-testid=shop-promo-end] button").click();
    await toast(s, "Promotion ended");
    await s.reload();
    check((await row().locator("[data-testid=shop-promo-status]").innerText()) === "Ended", "ended by the owner");
    check(sql(`select is_active from promotions where code = '${CODE}'`) === "f", "database: switched off");
  } finally {
    await b.close();
    sql(`update products set status = 'archived' where sku = 'FB-P${RUN}'`);
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); console.log(results.join("\n")); process.exit(1); });
