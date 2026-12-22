/**
 * Partner shops ("Abiye Business"), end to end, with the business address switched on:
 * Super Admin adds a shop and links its staff → customer picks "pick up at a partner shop" at checkout (full address shown)
 * → courier picks up → courier and shop check each other's PIN → customer's PIN at the shop → shop earns, Super Admin pays.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/partner.smoke.cjs
 */
const { chromium } = require("playwright");
const { spawn, execSync } = require("child_process");
const { adminLogin } = require("./_admin.cjs");
const { ensureCustomer, loginCustomer, fillIfEditable } = require("./_customer.cjs");

const PORT = 3108;
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const H = { shop: "shop.fantaf.test", ocs: "ocs.fantaf.test", ops: "operations.fantaf.test", courier: "courier.fantaf.test", business: "business.fantaf.test" };
const U = (k) => `http://${H[k]}:${PORT}`;

// The test addresses are plain http, where browsers give no location (the real site is HTTPS): a stand-in phone
// position. localStorage "__geo" = "ok" gives the position; anything else = location blocked.
const fakeGeo = (page) => page.addInitScript(() => {
  const g = {
    getCurrentPosition(ok, err) {
      if (localStorage.getItem("__geo") === "ok") ok({ coords: { latitude: 9.0301, longitude: 38.7401, accuracy: 20 } });
      else err({ code: 1, PERMISSION_DENIED: 1, message: "denied" });
    },
    watchPosition(ok, err) { this.getCurrentPosition(ok, err); return 1; },
    clearWatch() {},
  };
  Object.defineProperty(navigator, "geolocation", { get: () => g, configurable: true });
});
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 15000 });
const openMenu = async (page) => { await page.click("[data-testid=app-menu-open]"); await page.waitForSelector("[data-testid=app-menu]"); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ZONE = "40000000-0000-0000-0000-000000000001";

(async () => {
  sql(`insert into website_settings (key, value, is_public) values ('languages', '{"customer": false, "courier": true, "shop": true}', true) on conflict (key) do update set value = excluded.value`); // Amharic switch on for the two apps (Admin → Manage services)
  sql("delete from rate_limits; update products set stock_quantity = 80 where sku = 'SMP-CH-001'");
  sql(`update website_settings set value = value || '{"delivery_discounts": [], "free_delivery_threshold_etb": null}' where key = 'delivery'`);
  const make = async (prefix, role, name) => {
    const email = `${prefix}-${RUN}@example.com`;
    const id = await ensureCustomer(email, "PartnerE2E2026x");
    sql(`insert into profiles (id, full_name, role_id) select '${id}', '${name}', id from admin_roles where key = '${role}'`);
    return { email, id };
  };
  const courier = await make("pcourier", "courier", "Partner Run Courier");
  sql(`insert into vehicles (kind, assigned_to) values ('bicycle', '${courier.id}')`); // couriers need a vehicle to start work (0140)
  const clerk = await make("clerk", "partner", `Shop Clerk ${RUN}`);
  const mgr = await make("pmgr", "manager", "Partner Manager");
  const custEmail = `pcust-${RUN}@example.com`;
  await ensureCustomer(custEmail, "CustomerE2E2026x");
  const shopName = `Hawassa Corner ${RUN}`;
  const fee = sql(`select fee_etb from delivery_zones where id = '${ZONE}'`);
  const charger = sql("select id from products where sku = 'SMP-CH-001'");

  const app = spawn("npx", ["next", "start", "-p", String(PORT)], {
    env: { ...process.env, CUSTOMER_HOST: H.shop, STAFF_HOST: H.ocs, SUPER_ADMIN_HOST: H.ops, COURIER_HOST: H.courier, BUSINESS_HOST: H.business },
    stdio: ["ignore", "pipe", "pipe"], detached: true,
  });
  if (process.env.E2E_SERVER_LOG) { const f = require("fs").createWriteStream(process.env.E2E_SERVER_LOG); app.stdout.pipe(f); app.stderr.pipe(f); }
  const b = await chromium.launch({ args: ["--host-resolver-rules=MAP *.fantaf.test 127.0.0.1"] });
  const fresh = async (mobile) => (await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 1000 } })).newPage();
  try {
    for (let i = 0; i < 60; i++) { if ((await fetch(`http://127.0.0.1:${PORT}/`).catch(() => null))?.ok) break; await sleep(500); }

    // ---- Super Admin: add the shop, link the clerk
    const o = await fresh();
    await adminLogin(o, U("ops"), OWNER.email, OWNER.password);
    await o.goto(`${U("ops")}/admin/partners?tab=add`);
    await o.fill("#ps-name", shopName);
    await o.selectOption("#ps-zone", ZONE);
    await o.fill("#ps-address", "Piassa, next to the post office, 2nd floor");
    await o.fill("#ps-landmark", "Blue gate");
    await o.fill("#ps-phone", "0462201122");
    await o.fill("#ps-hours", "Mon–Sat 8:00–19:00");
    await o.fill("#ps-fee", "40");
    await o.click("button:has-text('Add shop')");
    await o.waitForURL(/\/admin\/partners\/[0-9a-f-]{36}\?created=1/, { timeout: 15000 });
    const shopId = new URL(o.url()).pathname.split("/").pop();
    check(sql(`select phone || ' ' || handling_fee_etb from partner_shops where id = '${shopId}'`) === "+251462201122 40.00", "Super Admin adds a partner shop (phone, handling fee)");
    await o.goto(`${U("ops")}/admin/partners`);
    check(await o.locator("[data-testid=shop-users-moved]").count() === 1, "Partner shops points to App users for shop users");
    await o.goto(`${U("ops")}/admin/app-users?tab=shops&q=${encodeURIComponent(clerk.email)}`);
    await o.locator("[data-testid=app-user-link]").first().click();
    await o.waitForURL(/\/admin\/app-users\/[0-9a-f-]{36}/);
    await o.goto(`${o.url().split("?")[0]}?tab=shop`);
    await o.locator("form:has([data-testid=shop-select]) [data-testid=edit-unlock]").click();
    await o.selectOption("[data-testid=shop-select]", shopId);
    await o.locator("form:has([data-testid=shop-select]) button[type=submit]").click();
    await toast(o, "Staff member linked");
    check(sql(`select shop_id from partner_staff where profile_id = '${clerk.id}'`) === shopId, "clerk linked to the shop");

    // ---- Business address: only partner shop staff
    const biz = await fresh(true);
    await adminLogin(biz, U("business"), clerk.email, "PartnerE2E2026x", "/business");
    check(new URL(biz.url()).pathname === "/business" && (await biz.locator("[data-testid=business-shop]").innerText()) === shopName, "Business app: the clerk signs in and sees their shop");
    await biz.goto(`${U("business")}/admin/orders`);
    check(new URL(biz.url()).pathname === "/business", "Business address: no admin portal");
    const man = await biz.evaluate(async (u) => (await fetch(u)).json(), `${U("business")}/manifest.webmanifest`);
    check(/Business/.test(man.name) && man.start_url === "/business", `Business address installs its own app ("${man.name}")`);
    const shopPage = await fresh();
    check((await shopPage.goto(`${U("shop")}/business`)).status() === 404, "customer address: no Business app");

    // ---- Customer: checkout → pick up at the partner shop
    const cu = await fresh();
    // http://*.fantaf.test is not a secure origin, so the browser hides crypto.randomUUID (the real site is HTTPS).
    await cu.addInitScript(() => {
      if (!crypto.randomUUID) crypto.randomUUID = () => "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));
    });
    const pageErrors = [];
    cu.on("pageerror", (e) => pageErrors.push(e.message));
    cu.on("console", (m) => { if (m.type() === "error") pageErrors.push(m.text().slice(0, 400)); });
    await loginCustomer(cu, U("shop"), custEmail, "CustomerE2E2026x");
    await cu.evaluate((c) => {
      localStorage.setItem("cart:v1", JSON.stringify([{ type: "product", productId: c, quantity: 1 }]));
      localStorage.setItem("checkout:prefs:v1", JSON.stringify({ method: "delivery", deliveryZoneId: null }));
    }, charger);
    await cu.goto(`${U("shop")}/checkout`);
    await cu.waitForSelector("text=Order summary");
    await cu.check("label:has-text('pick-up point near you') input[type=radio]");
    await fillIfEditable(cu, "#fullName", "Abebe Kebede");
    await fillIfEditable(cu, "#phone", "0911223355");
    await cu.check("label:has-text('I agree') input[type=checkbox]");
    await cu.click("button[type=submit]");
    await cu.waitForSelector("text=pick-up point is not available");
    check(true, "partner pickup without a shop chosen is refused");
    await cu.click(`[data-testid=pickup-point][data-value="${shopId}"]`);
    const det = await cu.locator("[data-testid=partner-shop-details]").innerText();
    check(det.includes("Piassa, next to the post office, 2nd floor") && det.includes("Blue gate") && det.includes("Mon–Sat") && det.includes("+251462201122"),
      "checkout shows the shop's full address, landmark, hours and phone");
    check((await cu.locator("dl div:has(dt:text-is('Delivery')) dd").innerText()).includes(`${Number(fee).toLocaleString("en-US")} ETB`), `checkout: delivery price of the shop's city (${fee} ETB)`);
    await cu.click("button[type=submit]");
    await cu.waitForURL(/\/order-success\//, { timeout: 20000 }).catch(async () => {
      await cu.screenshot({ path: "/tmp/claude-0/-home-user/43b91cff-2268-5ff6-8ef6-b36ff140d408/scratchpad/partner-checkout.png", fullPage: true });
      throw new Error(`checkout did not finish: ${(await cu.locator("[role=alert]").allInnerTexts()).join(" | ")} ${pageErrors.join(" | ")} ${cu.url()}`);
    });
    const orderId = cu.url().split("/order-success/")[1].split("?")[0];
    check(sql(`select fulfillment_method || ' ' || (partner_shop_id = '${shopId}') || ' ' || delivery_fee_etb from orders where id = '${orderId}'`) === `pickup true ${fee}`,
      "order placed: pickup at the partner shop, city delivery price");
    check((await cu.locator("[data-testid=order-partner-shop]").innerText()).includes("Piassa"), "order page shows the pickup shop's address");
    const orderNo = sql(`select order_number from orders where id = '${orderId}'`);
    sql(`update orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = '${orderId}'`);

    // ---- Dispatch: manager assigns the courier
    const m = await fresh();
    await adminLogin(m, U("ocs"), mgr.email, "PartnerE2E2026x");
    await m.goto(`${U("ocs")}/admin/couriers?tab=dispatch`);
    const row = m.locator("[data-testid=dispatch-list] li", { hasText: orderNo });
    check((await row.innerText()).includes(`to partner shop ${shopName}`), "Dispatch: the order goes to the partner shop");
    await row.locator("select[name=courier]").selectOption(courier.id);
    await row.locator("button:has-text('Assign')").click();
    await toast(m, "Courier assigned");
    await biz.goto(`${U("business")}/business`);
    check((await biz.locator("[data-testid=expected-order]", { hasText: orderNo }).count()) === 1, "Business app: order listed as coming soon");

    // ---- office, one progress panel: start preparing (staff), then packed + courier → the courier can pick it up
    await m.goto(`${U("ocs")}/admin/orders/${orderId}`);
    await m.locator("[data-testid=next-step] button:has-text('Start preparing')").click();
    await toast(m, "Preparing");
    await m.locator("[data-testid=next-step] button:has-text('Packed')").click();
    await toast(m, "Marked ready");
    check(sql(`select (ready_at is not null) || ' ' || (assigned_to is not null) || ' ' || status from orders where id = '${orderId}'`) === "true true processing",
      "partner order: Start preparing → Packed — hand to courier");

    // ---- Courier: picks up, sees the shop (not the customer)
    const c = await fresh(true);
    await adminLogin(c, U("courier"), courier.email, "PartnerE2E2026x", "/courier");
    const card = c.locator("[data-testid=delivery]", { hasText: orderNo });
    const text = await card.innerText();
    const custName = sql(`select customer_name from orders where id = '${orderId}'`);
    check(text.includes(`Take it to: ${shopName}`) && text.includes(`Customer: ${custName}`) && !text.includes("Charger") && !text.includes("ETB"),
      "courier sees the partner shop and the customer name — no products or prices");
    await card.locator("button:has-text('Picked up')").click();
    await toast(c, "Picked up");
    const courierPin = (await c.locator("[data-testid=delivery]", { hasText: orderNo }).locator("[data-testid=courier-handoff-pin]").innerText()).trim();
    check(/^\d{4}$/.test(courierPin), "courier app shows the hand-over PIN for the shop");

    // ---- Shop: enters the courier's PIN (wrong, then right) and shows its own PIN
    await biz.goto(`${U("business")}/business`);
    const inc = biz.locator("[data-testid=incoming-order]", { hasText: orderNo });
    const shopPin = (await inc.locator("[data-testid=shop-pin] p.font-mono").innerText()).trim();
    const incText = await inc.innerText();
    check(incText.includes(custName) && !incText.includes("Charger") && !incText.includes("ETB"), "Business app: order number and customer name only — no products or prices");
    await inc.locator("input[name=code]").fill(courierPin === "0000" ? "1111" : "0000");
    await inc.locator("button:has-text('Received')").click();
    await toast(biz, "That PIN is not right");
    await inc.locator("input[name=code]").fill(courierPin);
    await inc.locator("button:has-text('Received')").click();
    await toast(biz, "Courier's PIN checked");
    check(sql(`select status from orders where id = '${orderId}'`) === "out_for_delivery", "half done: the courier still has to enter the shop's PIN");

    // ---- Courier: enters the shop's PIN → at the shop
    await c.reload();
    const card2 = c.locator("[data-testid=delivery]", { hasText: orderNo });
    await card2.locator("input[name=code]").fill(shopPin);
    await card2.locator("button:has-text('Handed to shop')").click();
    await toast(c, "Shop PIN checked");
    check(sql(`select status || ' ' || (at_shop_at is not null) from orders where id = '${orderId}'`) === "ready_for_pickup true", "PINs checked both ways: order at the shop");
    check(Number(sql(`select amount_etb from courier_earnings where order_id = '${orderId}'`)) === Number(fee), "courier earned the city price at the hand-over");

    // ---- Customer: pickup PIN on the order page
    await cu.goto(`${U("shop")}/order-success/${orderId}`);
    const pin = (await cu.locator("[data-testid=pickup-code] p.font-mono").innerText()).trim();
    check(pin === sql(`select delivery_code from orders where id = '${orderId}'`), "customer sees their pickup PIN once the order is at the shop");

    // ---- Shop: customer comes, PIN → handed over
    await biz.goto(`${U("business")}/business`);
    const at = biz.locator("[data-testid=at-shop-order]", { hasText: orderNo });
    check((await at.innerText()).includes("Abebe") || (await at.innerText()).includes("E2E Customer"), "Business app: waiting order shows the customer's name");
    await at.locator("input[name=code]").fill(pin);
    await at.locator("button:has-text('Handed over')").click();
    await toast(biz, "Handed over to the customer");
    check(sql(`select status from orders where id = '${orderId}'`) === "completed", "customer's PIN checked: order completed");
    await biz.goto(`${U("business")}/business/earnings`);
    check((await biz.locator("[data-testid=business-earnings-list]").innerText()).includes(orderNo), "Business app: Earnings lists the order (handling fee, unpaid)");

    // ---- Super Admin: pay the shop from Finance (after the pay period), Excel
    await o.goto(`${U("ops")}/admin/partners/${shopId}?tab=payments`);
    check((await o.locator("[data-testid=partner-unpaid]").innerText()).includes(orderNo), "Super Admin: the shop's unpaid order");
    check((await biz.locator("[data-testid=payout-schedule]").innerText()).includes("Next payment"), "Business app: next pay day shown");
    sql(`update partner_earnings set earned_at = earned_at - interval '40 days' where shop_id = '${shopId}'`);
    await o.goto(`${U("ops")}/admin/finance`);
    const fs = o.locator(`[data-testid=finance-shop-${shopId}]`);
    check((await fs.locator("[data-testid=finance-due]").innerText()).replace(/\s/g, "").includes("40"), "Finance: the shop's net for the last pay period");
    check((await fs.locator("[data-testid=finance-bank]").innerText()).includes("No bank account"), "Finance: no bank account yet");
    o.on("dialog", (d) => d.accept());
    await fs.locator("input[name=amount]").fill("41");
    await fs.locator("input[name=reference]").fill("BANK-77");
    await fs.locator("button:has-text('Confirm payment made')").click();
    await toast(o, "not the amount due");
    await fs.locator("input[name=amount]").fill("40");
    await fs.locator("button:has-text('Confirm payment made')").click();
    await toast(o, "Payment of 40 ETB");
    check(await o.locator("[data-testid=finance-export]").count() === 0, "Finance: no Excel here (only on Excel exports)");
    const fx = await o.evaluate(async (u) => { const r = await fetch(u); return `${r.status} ${r.headers.get("content-type")}`; },
      `${U("ops")}/admin/exports/download?kind=finance_payouts&from=2026-01-01&to=2030-12-31`);
    check(fx.startsWith("200 application/vnd.openxmlformats"), "Super Admin downloads the shop & courier payments Excel");
    check(sql(`select count(*) from audit_logs where action = 'export_finance_payouts'`) !== "0", "payments Excel download logged");
    // ---- Business app: payment history for the shop owner only
    await biz.goto(`${U("business")}/business/payments`);
    check(await biz.locator("[data-testid=not-owner]").isVisible(), "Business app: an agent cannot see the payment history");
    sql(`update partner_staff set is_owner = true where profile_id = '${clerk.id}'`);
    await biz.goto(`${U("business")}/business`);
    await openMenu(biz);
    await biz.click("[data-testid=payments-link]");
    await biz.locator("[data-testid=payment-history]").waitFor();
    const hist = await biz.locator("[data-testid=payment-history]").innerText();
    check(hist.includes("40") && hist.includes("BANK-77") && hist.includes("For earnings up to"), "Business app: owner sees the payment, its period and reference");
    await biz.click("[data-testid=payment-history] summary");
    check((await biz.locator("[data-testid=payment-history]").innerText()).includes(orderNo), "Business app: owner sees which orders the payment covered");
    // the owner changes the shop's bank account; owners are emailed; Finance flags it until checked
    await biz.fill("[data-testid=shop-bank] input[name=bank_name]", "Bank of Abyssinia");
    await biz.fill("[data-testid=shop-bank] input[name=account_holder]", `${shopName} PLC`);
    await biz.fill("[data-testid=shop-bank] input[name=account_number]", "7000 1111 3333");
    await biz.click("[data-testid=shop-bank] button:has-text('Save bank account')");
    await toast(biz, "ending 3333");
    check(sql(`select account_number from payee_banks where party = 'shop' and ref_id = '${shopId}'`) === "7000 1111 3333", "Business app: owner saves the shop's bank account");
    check(sql(`select count(*) from notifications_outbox where event_type = 'shop_bank_changed' and recipient_user_id = '${clerk.id}'`) === "1", "the shop owner is emailed about the change");
    await biz.reload();
    check((await biz.locator("[data-testid=bank-locked]").innerText()).includes("Locked") && await biz.locator("[data-testid=shop-bank] button:has-text('Save bank account')").count() === 0, "Business app: once saved, the bank account is locked (change only by request)");
    await o.goto(`${U("ops")}/admin/finance`);
    check((await o.locator(`[data-testid=finance-shop-${shopId}] [data-testid=finance-bank-changed]`).innerText()).includes("Changed by the shop"), "Finance: bank account changed by the shop is flagged");
    sql(`update partner_staff set is_owner = false where profile_id = '${clerk.id}'`);
    check(sql(`select count(*) || ':' || sum(amount_etb) from partner_payouts where shop_id = '${shopId}'`) === "1:40.00", "shop payment recorded");
    const xl = await o.evaluate(async (u) => { const r = await fetch(u); return `${r.status} ${r.headers.get("content-type")}`; },
      `${U("ops")}/admin/exports/download?kind=partner_orders&from=2026-01-01&to=2030-12-31&shop=${shopId}`);
    check(xl.startsWith("200 application/vnd.openxmlformats"), "Super Admin downloads the partner shop orders Excel");
    await o.goto(`${U("ops")}/admin/exports`);
    check(await o.locator(`form:has([data-testid='export-Partner shop orders']) select[name=shop] option[value='${shopId}']`).count() === 1
      && await o.locator("[data-testid='export-Payouts (shops & couriers)']").count() === 1, "Excel exports: partner shop orders (per shop) and payouts");
    await o.goto(`${U("ops")}/admin/orders/${orderId}`);
    check((await o.locator("[data-testid=order-progress]").innerText()).includes("PINs checked both ways"), "admin order page: hand-over status in the progress panel");
    await o.goto(`${U("ops")}/admin/delivery-monitor?tab=log&app=business`);
    const log = await o.locator("main").innerText();
    check(log.includes("Wrong PIN entered") && log.includes(orderNo) && log.includes("hand-over PIN"), "Delivery monitor: the Business app's wrong PIN is in the app log");
    await o.goto(`${U("ops")}/admin/delivery-monitor?tab=people`);
    check((await o.locator("[data-testid=monitor-person]", { hasText: `Shop Clerk ${RUN}` }).innerText()).includes(shopName), "Delivery monitor: shop staff with their shop and last activity");
    check(sql(`select string_agg(payload->>'step', ',' order by id) from notifications_outbox where event_type = 'delivery_update' and payload->>'order_id' = '${orderId}'`)
      === "", "delivery steps are not sent to staff Telegram (0141: status is shown in the admin only)");

    // ---- Courier rung when paid (accepts in the app), office cancels at the shop → courier and shop see it cancelled
    await fakeGeo(c);
    await c.goto(`${U("courier")}/courier`);
    await c.evaluate(() => localStorage.setItem("__geo", "ok"));
    await c.click("[data-testid=start-work]");
    await c.waitForSelector("[data-testid=duty-panel] button:has-text('Go off duty')", { timeout: 15000 });
    sql(`update profiles set is_active = false where id <> '${courier.id}' and role_id = (select id from admin_roles where key = 'courier')`);
    const custId = sql(`select id from auth.users where email = '${custEmail}'`);
    const o2 = JSON.parse(sql(`set role service_role; select public.create_order_for_user('${custId}', jsonb_build_object('idempotency_key', gen_random_uuid(),
      'access_token_hash', encode(sha256(gen_random_uuid()::text::bytea), 'hex'), 'tracking_code_hash', encode(sha256(gen_random_uuid()::text::bytea), 'hex'),
      'locale', 'en', 'customer', jsonb_build_object('full_name', 'Second Customer', 'phone', '+251911445577'),
      'fulfillment', jsonb_build_object('method', 'pickup', 'partner_shop_id', '${shopId}'),
      'items', jsonb_build_array(jsonb_build_object('type', 'product', 'product_id', '${charger}', 'quantity', 1))))`));
    sql(`update orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = '${o2.order_id}'`);
    check(sql(`select c.id = '${courier.id}' and o.courier_id is null from courier_offers f join profiles c on c.id = f.courier_id join orders o on o.id = f.order_id
      where f.order_id = '${o2.order_id}' and f.status = 'ringing'`) === "t", "payment verified → the on-duty courier for the city is rung (not assigned yet)");
    await c.goto(`${U("courier")}/courier`);
    const offer = c.locator("[data-testid=delivery-offer]", { hasText: o2.order_number });
    check(/\d:\d\d/.test(await offer.locator("[data-testid=offer-countdown]").innerText()), "courier app: the ring shows the order and a countdown");
    await offer.locator("button:has-text('Accept')").click();
    for (let i = 0; i < 30 && sql(`select courier_id is not null from orders where id = '${o2.order_id}'`) !== "t"; i++) await c.waitForTimeout(500);
    check(sql(`select courier_id from orders where id = '${o2.order_id}'`) === courier.id, "courier accepts the ring → assigned to the order");
    await m.goto(`${U("ocs")}/admin/orders/${o2.order_id}`);
    check((await m.locator("[data-testid=delivery-stage]").innerText()).includes("courier assigned"), "admin order page: the stage the courier app also shows (courier assigned)");
    check(await m.locator("button:has-text('Mark out for delivery'), button:has-text('Mark ready for pickup')").count() === 0
      && await m.locator("[data-testid=next-step] button:has-text('Start preparing')").count() === 1, "only the next step is offered (no skipping to on the way / at the shop)");
    await m.locator("form:has(button:has-text('Cancel order')) textarea").fill("Customer asked to cancel");
    m.on("dialog", (d) => d.accept());
    await m.click("button:has-text('Cancel order')");
    await toast(m, "Order status updated");
    await c.goto(`${U("courier")}/courier`);
    check((await c.locator("[data-testid=cancelled-delivery]", { hasText: o2.order_number }).innerText()).includes("Customer asked to cancel"),
      "courier app: “Cancelled by the office” with the reason");
    await biz.goto(`${U("business")}/business`);
    check((await biz.locator("[data-testid=cancelled-order]", { hasText: o2.order_number }).innerText()).includes("Customer asked to cancel"),
      "Business app: the order shows as cancelled — do not hand over");

    // ---- English / Amharic switch (Business app), remembered on the phone
    await openMenu(biz);
    await biz.click("[data-testid=app-lang-am]");
    await biz.waitForSelector("[data-testid=app-lang][data-lang=am]");
    const amNav = await biz.locator("[data-testid=app-menu] nav").innerText();
    check(amNav.includes("ትዕዛዞች") && amNav.includes("ቅንብሮች"), "Business app in Amharic: the menu is in Amharic");
    await biz.keyboard.press("Escape");
    check((await biz.locator("h1").first().innerText()).startsWith("መነሻ") && (await biz.locator("[data-testid=cancelled-order]").first().innerText()).includes("በአቢዬ ተሰርዟል"),
      "Business app in Amharic: Home (orders in progress) is in Amharic");
    await biz.goto(`${U("business")}/business/settings`);
    check((await biz.locator("h1").innerText()) === "ቅንብሮች", "Business app: Amharic stays on after opening another page");
    await openMenu(biz);
    await biz.click("[data-testid=app-lang-en]");
    await biz.waitForSelector("[data-testid=app-lang][data-lang=en]");
    check((await biz.locator("h1").innerText()) === "Settings", "Business app: back to English");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n").slice(0, 6).join(" / ")}`);
  } finally {
    await b.close();
    try { process.kill(-app.pid, "SIGTERM"); } catch {}
    sql(`update profiles set is_active = false where id in ('${courier.id}', '${clerk.id}', '${mgr.id}'); update partner_shops set is_active = false where name = '${shopName}'`);
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
