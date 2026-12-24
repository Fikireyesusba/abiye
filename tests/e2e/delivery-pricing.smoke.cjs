/**
 * 0156: no home delivery for customers; "Use my current location" picks the nearest pick-up shop; the delivery fee
 * is priced by distance (selling shop → pick-up shop) as set by the Super Admin, with Abiye's commission.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/delivery-pricing.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin, edit } = require("./_admin.cjs");
const { ensureCustomer, loginCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });
const ADDIS = "40000000-0000-0000-0000-000000000001";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const PW = "PricingE2E2026x";

(async () => {
  const oldDelivery = sql("select value::text from website_settings where key = 'delivery'");
  const oldPricing = sql("select value::text from website_settings where key = 'delivery_pricing'");
  sql("delete from rate_limits; update website_settings set value = value || '{\"selling\": true}' where key = 'marketplace'");
  sql("update website_settings set value = value || '{\"delivery_enabled\": false, \"delivery_discounts\": [], \"free_delivery_threshold_etb\": null}' where key = 'delivery'");
  const shops = [];
  const shop = (name, sells, pickup, lat, lng) => {
    const id = sql(`insert into partner_shops (name, zone_id, address_line, phone, sells, is_pickup, commission_pct, lat, lng)
      values ('${name}', '${ADDIS}', 'Road ${name}', '+2519110${String(Math.floor(Math.random() * 100000)).padStart(5, "0")}', ${sells}, ${pickup}, ${sells ? 10 : "null"}, ${lat}, ${lng}) returning id`);
    shops.push(id);
    return id;
  };
  const seller = shop(`Price Seller ${RUN}`, true, false, 9.0, 38.79);
  const near = shop(`Near Pickup ${RUN}`, false, true, 9.02, 38.79);   // 2.22 km → × 1.3 = 2.89 km
  const far = shop(`Far Pickup ${RUN}`, false, true, 9.10, 38.79);     // 11.12 km → 14.46 km
  const pid = sql(`insert into products (slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status, shop_id, review_status, approved_at)
    select 'price-${RUN}', 'PR-${RUN}', 'Price lamp ${RUN}', 'Price lamp ${RUN}', category_id, 500, 5, 'active', '${seller}', 'approved', now()
      from products where sku = 'SMP-CH-001' returning id`);
  const email = `price-buyer-${RUN}@example.com`;
  const cust = await ensureCustomer(email, PW);
  sql(`update customer_accounts set full_name = 'Buyer ${RUN}', phone = '+2519' || lpad((floor(random() * 100000000))::bigint::text, 8, '0'), default_zone_id = '${ADDIS}' where id = '${cust}'`);
  let oid = null;

  const b = await chromium.launch();
  try {
    // ---- Super Admin: price by distance + commission (Couriers & delivery → Delivery settings)
    const a = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    await adminLogin(a, B, OWNER.email, OWNER.password);
    await a.goto(`${B}/admin/couriers?tab=delivery`);
    await edit(a, "[data-testid=pricing-base]");
    await a.check("[data-testid=pricing-enabled]");
    await a.fill("[data-testid=pricing-base]", "50");
    await a.fill("[data-testid=pricing-km]", "10");
    await a.fill("[data-testid=pricing-min]", "60");
    await a.fill("[data-testid=pricing-max]", "");
    await a.fill("[data-testid=pricing-commission]", "20");
    await a.locator("[data-testid=pricing-base]").locator("xpath=ancestor::form").locator("button[type=submit]").click();
    await toast(a, "Delivery prices saved");
    check(sql("select (value->>'enabled') || '/' || (value->>'per_km_etb') || '/' || (value->>'commission_pct') from website_settings where key = 'delivery_pricing'") === "true/10/20",
      "Super Admin turns on distance prices (50 ETB + 10 ETB/km) and a 20 % commission");
    check(sql("select count(*) > 0 from audit_logs where action = 'delivery_pricing_set' and created_at > now() - interval '5 minutes'") === "t", "price change is in the Activity log");
    check(!(await a.locator("[data-testid=home-delivery]").isChecked()), "home delivery is off for customers");

    // ---- customer: pick-up shops only, nearest first, fee by distance
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, permissions: ["geolocation"], geolocation: { latitude: 9.021, longitude: 38.79 } });
    const p = await ctx.newPage();
    await loginCustomer(p, B, email, PW, "/");
    await p.evaluate((id) => { localStorage.setItem("cart:v1", JSON.stringify([{ type: "product", productId: id, quantity: 1 }])); localStorage.removeItem("checkout:prefs:v1"); }, pid);
    await p.goto(`${B}/checkout`);
    await p.waitForSelector("text=Order summary");
    await p.waitForSelector("label:has-text('pick-up point near you') input[type=radio]");
    check(await p.locator("label:has-text('Home delivery')").count() === 0 && await p.locator("#addressLine").count() === 0, "no home delivery: no address to type");
    await p.locator("label:has-text('pick-up point near you') input[type=radio]").check();
    await p.click("[data-testid=near-me]");
    await p.waitForSelector(`[data-testid=pickup-point][data-value="${near}"][data-selected]`, { timeout: 15000 });
    const firstCard = p.locator("[data-testid=pickup-point]").first();
    const first = (await firstCard.innerText()).replace(/\s+/g, " ").trim();
    check(first.includes(`Near Pickup ${RUN}`) && /\d km/.test(first) && await firstCard.locator("[data-testid=pickup-nearest]").count() === 1,
      `"Use my current location": nearest pick-up point first, marked Nearest and chosen (${first.slice(0, 80)})`);
    const nearText = await p.locator(`[data-testid=pickup-point][data-value="${near}"] [data-testid=pickup-fee]`).innerText();
    const farText = await p.locator(`[data-testid=pickup-point][data-value="${far}"] [data-testid=pickup-fee]`).innerText();
    check(nearText.includes("79") && farText.includes("195"), `fee by distance from the selling shop: near 50 + 10 × 2.89 ≈ 79 ETB, far 50 + 10 × 14.46 ≈ 195 ETB (${nearText.trim()} | ${farText.trim()})`);
    check((await p.locator("[data-testid=pickup-distance]").innerText()).includes("2.89"), "chosen shop: delivery distance shown");
    // Or type the area: choose a place → every pick-up point sorted from it, nearest chosen again.
    await p.locator(`[data-testid=pickup-point][data-value="${far}"]`).click();
    await p.waitForSelector(`[data-testid=pickup-point][data-value="${far}"][data-selected]`);
    await p.fill("[data-testid=place-search]", "xy");
    await p.press("[data-testid=place-search]", "Enter");
    check((await p.locator("[data-testid=place-error]").innerText()).includes("at least 3 letters"), "area search: too short is refused (Enter does not place the order)");
    await p.fill("[data-testid=place-search]", "Bole");
    await p.click("[data-testid=place-search-go]");
    await p.waitForSelector("[data-testid=place-result]");
    check(await p.locator("[data-testid=place-result]").count() === 2, "area search: matching places listed");
    await p.locator("[data-testid=place-result]").first().click();
    await p.waitForSelector(`[data-testid=pickup-point][data-value="${near}"][data-selected]`, { timeout: 10000 });
    const order = await p.locator("[data-testid=pickup-point]").evaluateAll((els) => els.map((e) => e.getAttribute("data-value")));
    check(order.indexOf(near) < order.indexOf(far) && (await p.locator("[data-testid=sorted-from]").innerText()).includes("Bole Medhanialem"),
      "typed area: pick-up points nearest to it first, nearest chosen, the place named");
    await p.fill("[data-testid=place-search]", "nowhere-at-all");
    await p.click("[data-testid=place-search-go]");
    check((await p.waitForSelector("[data-testid=place-error]")) && (await p.locator("[data-testid=place-error]").innerText()).includes("No place found"), "area search: nothing found is said");
    await p.check("label:has-text('I agree') input[type=checkbox]");
    await p.click("button[type=submit]");
    await p.waitForURL(/\/order-success\//, { timeout: 20000 });
    oid = p.url().split("/order-success/")[1].split("?")[0];
    check(sql(`select delivery_fee_etb || '/' || delivery_km || '/' || courier_commission_pct || '/' || (partner_shop_id = '${near}') from orders where id = '${oid}'`) === "79.00/2.89/20.00/true",
      "order: 79 ETB delivery for 2.89 km to the chosen pick-up shop, 20 % commission kept");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    sql(`update website_settings set value = '${oldDelivery.replace(/'/g, "''")}'::jsonb where key = 'delivery'`);
    sql(`update website_settings set value = '${oldPricing.replace(/'/g, "''")}'::jsonb where key = 'delivery_pricing'`);
    if (oid) sql(`delete from order_shop_parts where order_id = '${oid}'; update orders set status = 'cancelled' where id = '${oid}'`);
    sql(`update products set status = 'archived' where id = '${pid}'`);
    sql(`update partner_shops set is_active = false where id in (${shops.map((s) => `'${s}'`).join(",")})`);
    await b.close();
    console.log(results.join("\n"));
    const failed = results.filter((r) => r.startsWith("FAIL")).length;
    console.log(`\n${results.length - failed}/${results.length} passed`);
    process.exit(failed ? 1 : 0);
  }
})();
