/**
 * Customer side menu (Personal details · My account · Settings · Contact · Terms) and "Collect at the shop":
 * a basket from ONE marketplace shop in the customer's city can be collected there — free, no courier; the shop
 * packs it in the Business app and hands it over with the customer's PIN.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/collect-shop.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin } = require("./_admin.cjs");
const { ensureCustomer, loginCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });
const ADDIS = "40000000-0000-0000-0000-000000000001";
const ADAMA = "40000000-0000-0000-0000-000000000002";

(async () => {
  sql("delete from rate_limits; update website_settings set value = value || '{\"selling\": true}' where key = 'marketplace'");
  const shopName = `Collect Shop ${RUN}`;
  const shop = sql(`insert into partner_shops (name, zone_id, address_line, phone, sells, is_pickup, commission_pct)
    values ('${shopName}', '${ADDIS}', 'Bole road, shop 7', '+251911000777', true, false, 10) returning id`);
  const clerkEmail = `collect-clerk-${RUN}@example.com`;
  const clerk = await ensureCustomer(clerkEmail, "CollectE2E2026x");
  sql(`insert into profiles (id, full_name, role_id) select '${clerk}', 'Clerk ${RUN}', id from admin_roles where key = 'partner'`);
  sql(`insert into partner_staff (profile_id, shop_id) values ('${clerk}', '${shop}')`);
  const pid = sql(`insert into products (slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status, shop_id, review_status, approved_at)
    select 'collect-${RUN}', 'CL-${RUN}', 'Collect lamp ${RUN}', 'Collect lamp ${RUN}', category_id, 500, 5, 'active', '${shop}', 'approved', now()
      from products where sku = 'SMP-CH-001' returning id`);
  const email = `collect-buyer-${RUN}@example.com`;
  const cust = await ensureCustomer(email, "CollectE2E2026x");
  sql(`update customer_accounts set full_name = 'Buyer ${RUN}', phone = '+2519' || lpad((floor(random() * 100000000))::bigint::text, 8, '0'), default_zone_id = '${ADDIS}' where id = '${cust}'`);

  const b = await chromium.launch();
  try {
    const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await loginCustomer(p, B, email, "CollectE2E2026x", "/");

    // ---- side menu
    await p.click("header button[aria-controls=account-menu]");
    await p.waitForSelector("#account-menu");
    const menu = p.locator("#account-menu");
    check(await menu.locator("[data-testid=view-profile]").count() === 0 && await menu.locator("[data-testid=drawer-user-id]").count() === 0
      && (await menu.locator("[data-testid=drawer-name]").innerText()).trim().length > 0
      && await menu.locator("[data-testid=drawer-details][href='/account/details']").count() === 1,
      "menu header: name only (User ID on Personal details), Personal details link under it");
    const hrefs = async (g) => menu.locator(`[data-testid=drawer-group-${g}] a`).evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    check(JSON.stringify(await hrefs("top")) === JSON.stringify(["/"]), "Home at the top (Personal details moved under the name)");
    const acc = await hrefs("account");
    check((await menu.locator("[data-testid=drawer-group-account]").innerText()).toLowerCase().includes("my account")
      && JSON.stringify(acc.filter((h) => h !== "/account/wallet")) === JSON.stringify(["/account/offers", "/account/orders"]), "My account: Wallet, My discounts, My orders");
    check(JSON.stringify(await hrefs("more")) === JSON.stringify(["/support", "/account/settings"]), "Help & support, then Settings");
    check(await menu.locator("a[href='/contact'], a[href='/about'], a[href='/terms']").count() === 0, "Contact, About us and Terms moved into Help & support");
    check(await menu.locator("a[href='/account/notifications']").count() === 0, "Notifications moved into Settings");
    check(await menu.locator("[data-testid=drawer-sign-out]").count() === 1, "Sign out at the bottom of the menu");
    await menu.locator("a[href='/account/settings']").click();
    await p.waitForURL(/\/account\/settings$/);
    const st = await p.locator("[data-testid=settings]").innerText();
    check(st.includes("Theme") && st.includes("App version"), "Settings: theme, app version");
    check(await p.locator("main form button:has-text('Sign out')").count() === 0, "Sign out only in the side menu, not on Settings");
    await p.goto(`${B}/support`);
    const more = await p.locator("[data-testid=support-more] a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    check(JSON.stringify(more) === JSON.stringify(["/contact", "/about", "/terms", "/privacy"]), "Help & support: Contact, About us, Terms, Privacy policy");
    await p.goto(`${B}/account/settings`);
    await p.goto(`${B}/account/profile`);
    check(new URL(p.url()).pathname === "/account/settings", "old Profile address opens Settings");
    check(await p.locator("[data-testid=back-link]").count() === 0, "Settings opens from the menu only (no back link)");
    await p.goto(`${B}/account/details`);
    check((await p.locator("main").innerText()).includes("Addis Ababa") && await p.locator("[data-testid=profile-user-id]").count() === 1,
      "Personal details: city and User ID");

    // ---- checkout: one shop in my city → "Collect at the shop", free
    await p.evaluate((id) => localStorage.setItem("cart:v1", JSON.stringify([{ type: "product", productId: id, quantity: 2 }])), pid);
    await p.goto(`${B}/checkout`);
    await p.waitForSelector("text=Order summary");
    await p.waitForSelector("[data-testid=collect-option]");
    check((await p.locator("[data-testid=collect-option]").innerText()).includes("Collect it myself from the seller"), "checkout offers collecting from the seller (same city)");
    await p.locator("[data-testid=collect-option] input").check();
    const before = await p.locator("main").innerText();
    check(!before.includes(shopName) && !before.includes("Bole road, shop 7") && (await p.locator("[data-testid=collect-shop-details]").innerText()).includes("once your payment is approved"),
      "before payment: no shop name or address, only the city");
    check(await p.locator("#zone").count() === 0 && await p.locator("#addressLine").count() === 0, "no delivery city or address needed");
    check((await p.locator("text=Free").count()) > 0, "delivery: free");
    await p.check("label:has-text('I agree') input[type=checkbox]");
    await p.click("button[type=submit]");
    await p.waitForURL(/\/order-success\//, { timeout: 20000 });
    const oid = p.url().split("/order-success/")[1].split("?")[0];
    check(sql(`select fulfillment_method || '/' || delivery_fee_etb || '/' || total_etb || '/' || (collect_shop_id = '${shop}') from orders where id = '${oid}'`) === "pickup/0.00/1000.00/true",
      "order: pickup at the shop, no delivery fee, 1000 ETB");
    await p.waitForSelector("text=Collect it myself from the seller", { timeout: 20000 }).catch(() => {});
    const body = await p.locator("body").innerText();
    check(body.includes("Collect it myself from the seller") && !body.includes(shopName) && !body.includes("Bole road, shop 7"), "order page before payment: the seller stays hidden");
    check(sql(`select (partner_snapshot ? 'name')::text || (partner_snapshot ? 'address_line')::text from orders where id = '${oid}'`) === "falsefalse", "unpaid order: no seller details stored for the customer");

    // ---- other city: not offered
    sql(`update customer_accounts set default_zone_id = '${ADAMA}' where id = '${cust}'`);
    await p.evaluate((id) => localStorage.setItem("cart:v1", JSON.stringify([{ type: "product", productId: id, quantity: 1 }])), pid);
    await p.goto(`${B}/checkout`);
    await p.waitForSelector("text=Order summary");
    await p.waitForTimeout(1500);
    check(await p.locator("[data-testid=collect-option]").count() === 0, "customer in another city: no collect option");

    // ---- paid → shop accepts, packs, hands over with the customer's PIN (no courier)
    sql(`update orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = '${oid}'`);
    check(sql(`select (courier_id is null)::text || (select count(*) from courier_offers where order_id = '${oid}') from orders where id = '${oid}'`) === "true0", "paid: no courier rung");
    const pin = sql(`select delivery_code from orders where id = '${oid}'`);
    await p.goto(`${B}/order-success/${oid}`);
    await p.waitForSelector("[data-testid=pickup-code]", { timeout: 20000 }).catch(() => {});
    check(await p.locator("[data-testid=pickup-code]").count() === 1 && (await p.locator("[data-testid=pickup-code]").innerText()).includes(pin), "customer sees the pickup PIN");
    const paidBody = await p.locator("body").innerText();
    check(paidBody.includes(`Collect at ${shopName}`) && paidBody.includes("Bole road, shop 7"), "paid: the shop's name and address appear");
    const s = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await adminLogin(s, B, clerkEmail, "CollectE2E2026x", "/business");
    await s.goto(`${B}/business`);
    const part = s.locator("[data-testid=shop-part]").filter({ hasText: `Collect lamp ${RUN}` });
    check(await part.locator("[data-testid=part-collect]").count() === 1 && (await part.innerText()).includes(`Buyer ${RUN}`), "Business app: customer collects here, with their name");
    await part.locator("button:has-text('Accept order')").click();
    await toast(s, "Order accepted");
    await part.locator("button:has-text('Packed')").click();
    await toast(s, "Marked as packed");
    check(sql(`select status from orders where id = '${oid}'`) === "ready_for_pickup", "packed: ready for the customer");
    await part.locator("[data-testid=part-customer-pin]").fill(pin === "0000" ? "1111" : "0000");
    await part.locator("button:has-text('Handed to customer')").click();
    await toast(s, "That PIN is not right");
    await part.locator("[data-testid=part-customer-pin]").fill(pin);
    await part.locator("button:has-text('Handed to customer')").click();
    await toast(s, "Handed over to the customer");
    check(sql(`select status from orders where id = '${oid}'`) === "completed", "right PIN: order completed");
    check(sql(`select amount_etb from partner_earnings where order_id = '${oid}' and kind = 'sale'`) === "900.00", "shop earns 1000 − 10% = 900");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    sql("update website_settings set value = value || '{\"selling\": false}' where key = 'marketplace'");
    await b.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
