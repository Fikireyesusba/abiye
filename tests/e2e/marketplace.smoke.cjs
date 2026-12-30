/**
 * Marketplace phase 1: Super Admin makes a partner shop a seller → shop adds a product + photo in the Business app
 * → staff reject (shop sees why) → shop fixes it → staff approve → live; a change to a live product waits for approval.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/marketplace.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { activateAccount, adminLogin, serviceLogin } = require("./_admin.cjs");
const { ensureCustomer, loginCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const openAppMenu = async (page) => { await page.click("[data-testid=app-menu-open]"); await page.waitForSelector("[data-testid=app-menu]"); };
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });
// 1×1 PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

(async () => {
  sql("delete from rate_limits; update website_settings set value = value || '{\"selling\": false}' where key = 'marketplace'");
  const shopName = `Bole Gadgets ${RUN}`;
  const shop = sql(`insert into partner_shops (name, zone_id, address_line, phone) values ('${shopName}', '40000000-0000-0000-0000-000000000001', 'Bole road, shop 4', '+251911000111') returning id`);
  const clerkEmail = `seller-${RUN}@example.com`;
  const clerk = await ensureCustomer(clerkEmail, "SellerE2E2026x");
  sql(`insert into profiles (id, full_name, role_id) select '${clerk}', 'Seller ${RUN}', id from admin_roles where key = 'partner'`);
  sql(`insert into partner_staff (profile_id, shop_id, can_manage_products) values ('${clerk}', '${shop}', true)`);
  const img = path.join(os.tmpdir(), `mk-${RUN}.png`);
  fs.writeFileSync(img, PNG);
  const b = await chromium.launch();
  try {
    // ---- not a seller yet: no Products tab
    const s = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await adminLogin(s, B, clerkEmail, "SellerE2E2026x", "/business");
    await s.goto(`${B}/business`);
    await openAppMenu(s);
    check(await s.locator("[data-testid=app-menu] a[href='/business/products']").count() === 0, "shop that does not sell: no My products in the menu");
    await s.keyboard.press("Escape");

    // ---- Super Admin: make it a seller (not a pickup point), commission 12%
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    o.on("dialog", (d) => d.accept());
    await adminLogin(o, B, OWNER.email, OWNER.password);
    await o.goto(`${B}/admin/partners/${shop}`);
    const form = o.locator("form:has(input[name=sells])");
    if (await form.locator("[data-testid=edit-unlock]").count()) await form.locator("[data-testid=edit-unlock]").click();
    await form.locator("input[name=sells]").check();
    await form.locator("input[name=is_pickup]").uncheck();
    await form.locator("input[name=commission_pct]").fill("12");
    await form.locator("button:has-text('Save marketplace settings')").click();
    await toast(o, "Marketplace settings saved");
    check(sql(`select sells::text || is_pickup::text || commission_pct from partner_shops where id = '${shop}'`) === "truefalse12.00", "Super Admin: shop sells, not a pickup point, 12% commission");
    await o.goto(`${B}/admin/partners`);
    check(await o.locator(`tr:has-text("${shopName}") :text-is("seller")`).count() === 1, "partner shops list marks the seller");

    // ---- shop adds a product
    await s.goto(`${B}/business`);
    await openAppMenu(s);
    check(await s.locator("[data-testid=app-menu] a[href='/business/products']").count() === 1, "seller: My products in the Business app menu");
    await s.keyboard.press("Escape");
    await s.goto(`${B}/business/products`);
    check(await s.locator("[data-testid=selling-soon]").count() === 1 && !(await s.locator("main").innerText()).includes("commission"), "shows that selling opens soon");
    await s.click("[data-testid=add-product]");
    await s.fill("input[name=name_en]", `Leather case ${RUN}`);
    await s.selectOption("select[name=category_id]", { index: 1 });
    await s.fill("input[name=price_etb]", "300");
    await s.selectOption("[data-testid=merchant-audience]", "kids");
    await s.fill("input[name=stock_quantity]", "7");
    await s.fill("textarea[name=description_en]", "Fits most phones.");
    await s.click("button:has-text('Send for approval')");
    await s.waitForURL(/\/business\/products\/[0-9a-f-]{36}\?added=1/, { timeout: 20000 });
    const pid = s.url().match(/products\/([0-9a-f-]{36})/)[1];
    check((await s.locator("[data-testid=product-state]").innerText()).includes("waiting for approval"), "new product: waiting for approval");
    await s.setInputFiles("input[aria-label='Upload product photos']", img);
    await toast(s, "Photo added");
    await s.waitForSelector("[data-testid=merchant-photos] li");
    check((await s.locator("[data-testid=merchant-photos]").innerText()).includes("waiting for approval"), "photo uploaded (checked on the server), waiting for approval");
    check(sql(`select status || review_status || stock_quantity || audience from products where id = '${pid}'`) === "draftpending7kids", "database: draft, pending, stock 7, for kids");
    await openAppMenu(s);
    check((await s.locator("[data-testid=menu-products-badge]").innerText()).trim() === "1", "menu: My products shows 1 waiting");
    await s.keyboard.press("Escape");

    // ---- staff: reject with a reason
    await o.goto(`${B}/admin/product-approvals`);
    check(await o.locator("aside a[href='/admin/product-approvals']").count() === 1, "Product approvals in the admin menu");
    const card = o.locator(`[data-product="${pid}"]`);
    check(await card.count() === 1 && await card.locator("img").count() === 1 && (await card.innerText()).includes("Fits most phones"), "approval card shows details and the photo");
    check((await card.locator("[data-testid=approval-audience]").innerText()) === "Kids", "approval card shows who it is for (Kids)");
    await card.locator("input[name=note]").fill("Please add the phone models it fits");
    await card.locator("button:has-text('Reject')").click();
    await toast(o, "Rejected");
    await s.goto(`${B}/business/products/${pid}`);
    check((await s.locator("[data-testid=review-note]").innerText()).includes("phone models"), "shop sees why it was not approved");
    await s.fill("textarea[name=description_en]", "Fits iPhone 13–15 and Samsung S22–S24.");
    await s.click("button:has-text('Save and send for approval')");
    await toast(s, "sent for approval");
    check(sql(`select review_status from products where id = '${pid}'`) === "pending", "fixed and sent again");

    // ---- staff approve → live
    await o.goto(`${B}/admin/product-approvals`);
    await o.locator(`[data-product="${pid}"] button:has-text('Approve')`).click();
    await toast(o, "Approved");
    check(sql(`select status || review_status from products where id = '${pid}'`) === "activeapproved"
      && sql(`select bool_and(approved)::text from product_images where product_id = '${pid}'`) === "true", "approved: live with its photo");
    const slug = sql(`select slug from products where id = '${pid}'`);
    const anon = await (await b.newContext()).newPage();
    await anon.goto(`${B}/products/${slug}`);
    check(!(await anon.locator("body").innerText()).includes(`Leather case ${RUN}`), "store: hidden while marketplace selling is off");
    sql("update website_settings set value = value || '{\"selling\": true}' where key = 'marketplace'");
    await anon.goto(`${B}/products/${slug}`);
    check((await anon.locator("h1").first().innerText()).includes(`Leather case ${RUN}`), "selling on: product page is live");

    // ---- change to a live product waits; stock changes at once
    await s.goto(`${B}/business/products/${pid}`);
    check((await s.locator("[data-testid=product-state]").innerText()).includes("live"), "shop sees it live");
    await s.fill("input[name=price_etb]", "350");
    await s.click("button:has-text('Send change for approval')");
    await toast(s, "Change sent for approval");
    await s.fill("input[name=stock_quantity]", "4");
    await s.click("button:has-text('Update stock')");
    await toast(s, "Stock updated");
    check(sql(`select price_etb || '/' || stock_quantity from products where id = '${pid}'`) === "320.00/4" || sql(`select price_etb || '/' || stock_quantity from products where id = '${pid}'`) === "300.00/4",
      "price stays until approved, stock changed at once");
    await o.goto(`${B}/admin/product-approvals?tab=changes`);
    const ch = o.locator("[data-testid=approvals-changes] [data-change]").first();
    check((await ch.innerText()).includes("350"), "staff see the price change (now vs new)");
    await ch.locator("button:has-text('Approve')").click();
    await toast(o, "Change approved");
    check(sql(`select price_etb from products where id = '${pid}'`) === "350.00", "approved change applied");
    check(Number(sql(`select count(*) from audit_logs where entity_id = '${pid}' and action in ('merchant_product_submitted','product_rejected','product_approved','merchant_change_submitted','product_change_approved')`)) >= 5,
      "every step in the activity log");

    // ---- staff edit only Abiye shop products: a partner product is view only in the admin
    await o.goto(`${B}/admin/products/${pid}/edit`);
    check(await o.locator("[data-testid=product-read-only]").count() === 1 && await o.locator("input[name=name_en]").count() === 0
      && await o.locator("button:has-text('Archive product')").count() === 0, "admin: partner product is view only (no form, no archive / delete)");
    const ownId = sql("select id from products where sku = 'SMP-CH-001'");
    await o.goto(`${B}/admin/products/${ownId}/edit`);
    check(await o.locator("[data-testid=product-read-only]").count() === 0 && await o.locator("input[name=name_en]").count() === 1, "admin: Abiye shop product can be edited");

    // ---- Admin → Shops → the shop: Products and Promotions tabs; Abiye removes a live product, then puts it back (0164)
    await o.goto(`${B}/admin/partners/${shop}?tab=products`);
    const row = o.locator(`[data-testid=shop-product]:has-text("Leather case ${RUN}")`);
    check(await row.count() === 1 && (await row.locator("[data-testid=shop-product-state]").innerText()) === "Live", "admin shop page: Products tab lists the shop's product as Live");
    await row.locator("[data-testid=product-takedown] summary").click();
    await row.locator("textarea[name=note]").fill("Counterfeit brand reported");
    await row.locator("button:has-text('Remove now')").click();
    await toast(o, "Removed from the website");
    check(sql(`select status || '/' || review_status || '/' || (taken_down_at is not null) from products where id = '${pid}'`) === "draft/rejected/true", "removed: off the website, marked removed by Abiye");
    await anon.goto(`${B}/products/${slug}`);
    check(!(await anon.locator("body").innerText()).includes(`Leather case ${RUN}`), "store: removed product is gone");
    await s.goto(`${B}/business/products/${pid}`);
    check((await s.locator("[data-testid=product-state]").innerText()).includes("removed by Abiye") && (await s.locator("[data-testid=review-note]").innerText()).includes("Counterfeit brand reported"),
      "Business app: the shop sees it was removed by Abiye, and why");
    await o.goto(`${B}/admin/products/${pid}/edit`);
    check(await o.locator("[data-testid=product-taken-down]").count() === 1, "admin product page: shows removed by Abiye");
    await o.locator("[data-testid=product-restore] button").click();
    await toast(o, "Back on the website");
    check(sql(`select status || '/' || review_status || '/' || (taken_down_at is null) from products where id = '${pid}'`) === "active/approved/true", "put back: live again");
    await o.goto(`${B}/admin/partners/${shop}?tab=promotions`);
    check((await o.locator("body").innerText()).includes("No shop promotions yet"), "admin shop page: Promotions tab (none yet for this shop)");

    // ---- phase 2: a customer buys it → the shop packs → the courier collects with a code → admin sees the shop part
    const cust = await ensureCustomer(`buyer-${RUN}@example.com`, "BuyerE2E2026x");
    const courierEmail = `mkcourier-${RUN}@example.com`;
    const courier = await ensureCustomer(courierEmail, "CourierE2E2026x");
    sql(`insert into profiles (id, full_name, role_id) select '${courier}', 'Courier ${RUN}', id from admin_roles where key = 'courier'`);
    const key = `${RUN}-o`;
    const oid = sql(`select (create_order_for_user('${cust}', jsonb_build_object('idempotency_key', gen_random_uuid(),
      'access_token_hash', encode(sha256(convert_to('tok-${key}', 'UTF8')), 'hex'), 'tracking_code_hash', encode(sha256(convert_to('trk-${key}', 'UTF8')), 'hex'),
      'locale', 'en', 'customer', jsonb_build_object('full_name', 'Buyer ${RUN}', 'phone', '+251911223344'),
      'fulfillment', jsonb_build_object('method', 'delivery', 'delivery_zone_id', '40000000-0000-0000-0000-000000000001', 'address_line', 'Bole, House 9'),
      'items', jsonb_build_array(jsonb_build_object('type', 'product', 'product_id', '${pid}', 'quantity', 1)))) ->> 'order_id')`);
    check(sql(`select payout_etb || '/' || status from order_shop_parts where order_id = '${oid}'`) === "308.00/waiting", "order: shop part 350 − 12% = 308, waiting for payment");
    sql(`update orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now(), courier_id = '${courier}', courier_assigned_at = now() where id = '${oid}'`);
    await s.goto(`${B}/business`);
    await s.evaluate(() => localStorage.removeItem("business:ack-new-order"));
    await s.reload();
    await s.waitForSelector("[data-testid=new-order-ringing]", { timeout: 10000 });
    check((await s.locator("[data-testid=new-order-ringing]").innerText()).includes("New order!")
      && await s.evaluate(() => document.documentElement.dataset.lastSound) === "chime", "Business app: a new order rings (built-in chime) with a New order! alert");
    await s.click("[data-testid=new-order-ringing]");
    await s.waitForSelector("[data-testid=new-order-ringing]", { state: "detached" });
    await s.reload();
    check(await s.locator("[data-testid=new-order-ringing]").count() === 0, "…tapping the alert stops it (it does not ring again for the same order)");
    const part = s.locator("[data-testid=shop-part]").first();
    check((await part.innerText()).includes("308.00"), "Business app: order to pack with the shop's payout");
    check((await s.locator("[data-testid=stat-to-accept]").innerText()).startsWith("1") && (await s.locator("[data-testid=active-value]").innerText()).includes("308.00"),
      "Business Home: numbers for the orders in progress (1 to accept, value of the shop's share)");
    check(!(await part.innerText()).includes(`Buyer ${RUN}`), "Business app: no customer details");
    check(await part.locator("[data-testid=part-new]").count() === 1 && await part.locator("button:has-text('Packed')").count() === 0,
      "Business app: a new order must be accepted before packing");
    await part.locator("button:has-text('Accept order')").click();
    await toast(s, "Order accepted");
    check(sql(`select accepted_at is not null from order_shop_parts where order_id = '${oid}'`) === "t"
      && sql(`select shops_accepted_at is not null from orders where id = '${oid}'`) === "t", "shop accepted → the order is marked accepted");
    await part.locator("button:has-text('Packed')").click();
    await toast(s, "Marked as packed");
    const c = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await adminLogin(c, B, courierEmail, "CourierE2E2026x", "/courier");
    sql(`update partner_shops set lat = 9.0123, lng = 38.7612 where id = '${shop}'`);
    await c.goto(`${B}/courier`);
    check((await c.locator("[data-testid=next-stop-name]").innerText()).includes(shopName)
      && ((await c.locator("[data-testid=navigate]").getAttribute("href")) ?? "").startsWith("https://www.google.com/maps/dir/?api=1&destination=9.0123,38.7612")
      && await c.locator("[data-testid=courier-home-map][data-nav=on]").count() === 1,
      "courier Home: the map routes to the packed shop, Navigate opens Google Maps");
    {
      // Just accepted (Home with ?go=1): Google Maps opens by itself, once.
      let opened = "";
      await c.route("https://www.google.com/maps/**", (r) => { opened = r.request().url(); return r.fulfill({ status: 200, contentType: "text/html", body: "<p>maps</p>" }); });
      await c.goto(`${B}/courier?go=1`);
      for (let i = 0; i < 20 && !opened; i++) await c.waitForTimeout(250);
      check(opened.startsWith("https://www.google.com/maps/dir/?api=1&destination=9.0123,38.7612"), "after accepting: Google Maps opens with directions to the shop");
      await c.goBack().catch(() => {});
      await c.waitForTimeout(500);
      check(new URL(c.url()).search === "", "back in the app: the address no longer opens Maps again");
      await c.unroute("https://www.google.com/maps/**");
    }
    const stop = c.locator("[data-testid=shop-stop]").first();
    check((await stop.innerText()).includes(shopName), "courier app: shop stop to collect from");
    const code = (await stop.locator("[data-testid=stop-code] p.font-mono").innerText()).trim();
    check(/^\d{4}$/.test(code), "courier app: 4-digit code shown once packed");
    await c.locator("button:has-text('Picked up')").click().catch(() => {});
    await toast(c, "Collect the items from every shop first");
    check(true, "courier cannot leave before collecting from the shop");
    await s.goto(`${B}/business`);
    await s.locator("[data-testid=shop-part] input[name=code]").fill(code);
    await s.locator("[data-testid=shop-part] button:has-text('Handed to courier')").click();
    await toast(s, "Handed to the courier");
    check(sql(`select status from order_shop_parts where order_id = '${oid}'`) === "collected", "shop enters the courier's code: collected");
    check(await s.locator("[data-testid=shop-part]").count() === 0, "Business Home: a finished order leaves Home");
    await s.goto(`${B}/business/orders?days=7`);
    {
      const row = s.locator("[data-testid=history-row]", { hasText: sql(`select order_number from orders where id = '${oid}'`) });
      check(await row.count() === 1 && (await row.innerText()).includes("collected") && (await row.innerText()).includes("308.00"),
        "Business Orders: the order history lists the collected order with the shop's share");
    }
    await o.goto(`${B}/admin/orders/${oid}`);
    check((await o.locator("[data-testid=order-shop-parts]").innerText()).includes("Collected by courier"), "admin order page: shop part collected, with the shop's share");
    sql(`update orders set status = 'completed', delivered_at = now() where id = '${oid}'`);
    await s.goto(`${B}/business/earnings`);
    check((await s.locator("[data-testid=business-earnings-list]").innerText()).includes("308 ETB"), "completed: the sale is in the shop's earnings");
    sql(`update profiles set is_active = false where id = '${courier}'`);
    const buyer = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await loginCustomer(buyer, B, `buyer-${RUN}@example.com`, "BuyerE2E2026x", `/order-success/${oid}`);
    await buyer.goto(`${B}/order-success/${oid}`);
    check((await buyer.locator("[data-testid=item-seller]").first().innerText()).includes(shopName), 'customer order page (paid): "Sold by" the shop');

    // ---- refund after completion, taken back from the shop
    await o.goto(`${B}/admin/orders/${oid}`);
    await o.locator("[data-testid=refund-panel] summary").click();
    const rf = o.locator("[data-testid=refund-panel] form");
    await rf.locator("input[name=amount]").fill("100");
    await rf.locator("select[name=reason_kind]").selectOption("damaged");
    await rf.locator("input[name=reason]").fill(`Scratched case ${RUN}`);
    await rf.locator("select[name=method]").selectOption("cash");
    await rf.locator("select[name=shopPart]").selectOption({ index: 1 });
    await rf.locator("input[name=shopAmount]").fill("100");
    await rf.locator("button:has-text('Record refund')").click();
    await toast(o, "deducted from the shop's payout");
    check(sql(`select amount_etb from partner_earnings where shop_id = '${shop}' and kind = 'adjustment'`) === "-100.00", "refund: 100 taken back from the shop's payout");
    await s.goto(`${B}/business/earnings`);
    check((await s.locator("[data-testid=business-earnings-list]").innerText()).includes(`Scratched case ${RUN}`), "shop sees the deduction and why");
    sql(`update products set low_stock_threshold = 10 where id = '${pid}'`);
    await o.goto(`${B}/admin/inventory?filter=low`);
    check(!(await o.locator("body").innerText()).includes(`Leather case ${RUN}`), "Abiye's inventory / low stock: no shop products");

    // ---- the shop cannot supply a paid order: it cancels with a written reason → customer + operations team told
    const key2 = `${RUN}-c`;
    const oid2 = sql(`select (create_order_for_user('${cust}', jsonb_build_object('idempotency_key', gen_random_uuid(),
      'access_token_hash', encode(sha256(convert_to('tok-${key2}', 'UTF8')), 'hex'), 'tracking_code_hash', encode(sha256(convert_to('trk-${key2}', 'UTF8')), 'hex'),
      'locale', 'en', 'customer', jsonb_build_object('full_name', 'Buyer ${RUN}', 'phone', '+251911223344'),
      'fulfillment', jsonb_build_object('method', 'delivery', 'delivery_zone_id', '40000000-0000-0000-0000-000000000001', 'address_line', 'Bole, House 9'),
      'items', jsonb_build_array(jsonb_build_object('type', 'product', 'product_id', '${pid}', 'quantity', 1)))) ->> 'order_id')`);
    const stockBefore = sql(`select stock_quantity from products where id = '${pid}'`);
    sql(`update orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = '${oid2}'`);
    check(sql(`select accept_due_at between now() + interval '5 hours 59 minutes' and now() + interval '6 hours 1 minute' from order_shop_parts where order_id = '${oid2}'`) === "t",
      "paid order: the shop has 6 hours to accept");
    check(sql(`select count(*) from courier_offers where order_id = '${oid2}'`) === "0", "no courier is rung before the shop accepts");
    await s.goto(`${B}/business`);
    const p2 = s.locator("[data-testid=shop-part]").first();
    await p2.locator("summary:has-text('Cancel the order')").click();
    s.once("dialog", (d) => d.accept());
    await p2.locator("[data-testid=part-cancel-reason]").fill("Out of stock, sorry");
    await p2.locator("button:has-text('Cancel order')").click();
    await toast(s, "Order cancelled");
    check(sql(`select status || '/' || (select status from order_shop_parts where order_id = o.id) from orders o where id = '${oid2}'`) === "cancelled/cancelled"
      && sql(`select stock_quantity from products where id = '${pid}'`) === String(Number(stockBefore) + 1), "shop cancels with a reason: order cancelled, stock back");
    check(sql(`select payload->>'reason' from notifications_outbox where event_type = 'ops_shop_cancelled' and payload->>'order_id' = '${oid2}' limit 1`) === "Out of stock, sorry",
      "operations team gets the Telegram alert with the reason");
    check(sql(`select note from order_status_history where order_id = '${oid2}' and to_status = 'cancelled' limit 1`).includes("Out of stock, sorry"),
      "the order's history keeps the shop's reason (the customer's email and phone notification show it)");
    await o.goto(`${B}/admin/orders/${oid2}`);
    check((await o.locator("[data-testid=order-shop-parts]").innerText()).includes("Out of stock, sorry"), "admin order page: the shop's reason");

    // ---- phase 3: Super Admin makes the clerk the owner → owner requests an agent → admin approves → agent works, can't manage the team → owner switches it off
    await o.goto(`${B}/admin/partners/${shop}`);
    await o.locator(`[data-testid=shop-team] li:has-text("Seller ${RUN}") button:has-text('Make owner')`).click();
    await toast(o, "Owner set");
    await s.goto(`${B}/business/shop`);
    await openAppMenu(s);
    check(await s.locator("[data-testid=team-link]").count() === 1, "owner: Staff in the menu");
    await s.keyboard.press("Escape");
    check(await s.locator("[data-testid=shop-page-link]").count() === 0, "My shop: no public shop page");
    await s.goto(`${B}/business/team`);
    const agentEmail = `agent${RUN}@gmail.com`;
    await s.fill("[data-testid=agent-request] input[name=first_name]", "Agent");
    await s.fill("[data-testid=agent-request] input[name=last_name]", RUN);
    await s.fill("[data-testid=agent-request] input[name=phone]", "0912 345 678");
    await s.fill("[data-testid=agent-request] input[name=email]", agentEmail);
    await s.click("[data-testid=agent-request] button:has-text('Send request to Abiye')");
    await toast(s, "sent to Abiye");
    check(sql(`select count(*) from partner_staff where shop_id = '${shop}'`) === "1", "owner's agent request does not create anyone yet");
    await s.goto(`${B}/business/requests`);
    check((await s.locator("[data-testid=request]").first().getAttribute("data-status")) === "pending", "owner sees the agent request waiting under Help & tickets");
    const agentTicket = sql(`select id from support_tickets where shop_id = '${shop}' and request_kind = 'new_agent' order by created_at desc limit 1`);
    // The service portal signs in with its own password (0180): its own browser, as on service.abiye.site.
    const os = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    await serviceLogin(os, B, OWNER.email);
    await os.goto(`${B}/service/customer/${agentTicket}`);
    const ar = os.locator(`[data-testid=ticket-request][data-kind=new_agent]`);
    check((await ar.innerText()).includes(agentEmail), "Admin ticket: the agent request is in the ticket");
    check((await ar.innerText()).includes("+251912345678"), "Admin ticket: the agent's name, phone and email");
    const since = Date.now();
    await ar.locator("button:has-text('Approve — create the account')").click();
    await toast(os, "Agent account created");
    const pw = await activateAccount(os, B, agentEmail, "AgentOwn2026!x", since);
    check(!!pw && sql(`select count(*) from partner_staff ps join profiles p on p.id = ps.profile_id where ps.shop_id = '${shop}' and p.phone = '+251912345678' and not ps.can_manage_products`) === "1", "admin approves: agent created (activation email, they choose the password), no product rights");
    const ag = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await adminLogin(ag, B, agentEmail, pw, "/business");
    await ag.goto(`${B}/business`);
    check((await ag.locator("[data-testid=business-shop]").innerText()).includes(shopName), "agent signs in to the shop's Business app");
    await ag.goto(`${B}/business/team`);
    check(await ag.locator("[data-testid=not-owner]").count() === 1, "agent cannot manage the team");
    await ag.goto(`${B}/business/products`);
    check(await ag.locator("[data-testid=no-product-rights]").count() === 1, "agent without product rights cannot add products");
    // licences: the owner is the free user, the new agent needs an extra licence (price set by Finance)
    await o.goto(`${B}/admin/billing/${shop}`);
    await o.fill("[data-testid=licence-price] input[name=price]", "300");
    await o.click("[data-testid=licence-price] button:has-text('Save price')");
    await toast(o, "saved");
    check(sql(`select string_agg(kind, ',' order by kind) from private.shop_licences where shop_id = '${shop}' and ends_on is null`) === "free,paid", "licences: owner free, agent paid");
    await ag.goto(`${B}/business/billing`);
    check(await ag.locator("[data-testid=not-owner]").count() === 1, "agent cannot see Billing");
    await s.goto(`${B}/business/billing`);
    check((await s.locator("[data-testid=billing-plan]").innerText()).includes("300"), "owner sees the licence price under Billing");
    const billingText = (await s.locator("main").innerText()).toLowerCase();
    check(!billingText.includes("commission") && (await s.locator("[data-testid=statement-share]").count()) > 0, "Billing: the shop's share, never Abiye's commission");
    s.on("dialog", (d) => d.accept());
    await s.goto(`${B}/business/team`);
    check(await s.locator("[data-testid=licence-badge]:has-text('extra licence')").count() === 1, "Team shows which user has an extra licence");
    await s.locator(`[data-testid=team-member]:has-text("Agent ${RUN}") button:has-text('Switch off')`).click();
    await toast(s, "Switched off");
    check(sql(`select is_active::text from profiles p join auth.users u on u.id = p.id where u.email = '${agentEmail}'`) === "false", "owner switches the agent off");

    // ---- store: the seller stays hidden (no "Sold by", no shop page)
    await anon.goto(`${B}/products/${slug}`);
    check(await anon.locator("[data-testid=sold-by]").count() === 0 && !(await anon.locator("main").innerText()).includes(shopName), "product page: no shop name");
    const shopSlug = sql(`select slug from partner_shops where id = '${shop}'`);
    const res = await anon.goto(`${B}/sellers/${shopSlug}`);
    check(res?.status() === 404, "no public shop page");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    sql("update website_settings set value = value || '{\"selling\": false}' where key = 'marketplace'");
    sql(`update products set status = 'archived' where shop_id = '${shop}'`);
    sql(`update profiles set is_active = false where id = '${clerk}'`);
    sql(`update partner_shops set is_active = false where id = '${shop}'`);
    await b.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
