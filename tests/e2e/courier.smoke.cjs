/**
 * Separate addresses (customers / staff / Super Admin / couriers) and the courier app, end to end.
 * Starts its own server with the address split switched on; the browser maps *.fantaf.test to this machine.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/courier.smoke.cjs
 */
const { chromium } = require("playwright");
const { spawn, execSync } = require("child_process");
const { adminLogin, nextCode, edit, serviceLogin } = require("./_admin.cjs");
const { ensureCustomer, loginCustomer } = require("./_customer.cjs");

const PORT = 3107;
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const H = { shop: "shop.fantaf.test", ocs: "ocs.fantaf.test", ops: "operations.fantaf.test", courier: "courier.fantaf.test" };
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The side menu (☰ top left): everything of the app is opened from there.
const openMenu = async (page) => { await page.click("[data-testid=app-menu-open]"); await page.waitForSelector("[data-testid=app-menu]"); };

async function tryLogin(page, base, email, password) {
  await page.goto(`${base}/admin/login`);
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.click("button[type=submit]");
  await page.waitForSelector("text=signs in at a different address", { timeout: 15000 }).catch(() => {});
  return (await page.locator("text=signs in at a different address").count()) > 0;
}

(async () => {
  sql(`insert into website_settings (key, value, is_public) values ('languages', '{"customer": false, "courier": true, "shop": true}', true) on conflict (key) do update set value = excluded.value`); // Amharic switch on for the two apps (Admin → Manage services)
  sql("delete from rate_limits; update products set stock_quantity = 80 where sku = 'SMP-CH-001'");
  const courierEmail = `courier-${RUN}@example.com`;
  const courierId = await ensureCustomer(courierEmail, "CourierE2E2026x");
  sql(`insert into profiles (id, full_name, role_id) select '${courierId}', 'Test Courier', id from admin_roles where key = 'courier'`);
  const mgrEmail = `mgr-${RUN}@example.com`;
  const mgrId = await ensureCustomer(mgrEmail, "ManagerE2E2026x");
  sql(`insert into profiles (id, full_name, role_id) select '${mgrId}', 'Test Manager', id from admin_roles where key = 'manager'`);
  const custEmail = `deliv-${RUN}@example.com`;
  const custId = await ensureCustomer(custEmail, "CustomerE2E2026x");
  // a paid delivery order for the customer
  const zone = sql("select id from delivery_zones where is_active order by sort_order limit 1");
  const order = JSON.parse(sql(`set role service_role; select public.create_order_for_user('${custId}', jsonb_build_object('idempotency_key', gen_random_uuid(),
    'access_token_hash', encode(sha256(gen_random_uuid()::text::bytea), 'hex'), 'tracking_code_hash', encode(sha256(gen_random_uuid()::text::bytea), 'hex'),
    'locale', 'en', 'customer', jsonb_build_object('full_name', 'Delivery Customer', 'phone', '+251911445566'),
    'fulfillment', jsonb_build_object('method', 'delivery', 'delivery_zone_id', '${zone}', 'address_line', 'Bole, House 12', 'instructions', 'Blue gate'),
    'items', jsonb_build_array(jsonb_build_object('type', 'product', 'product_id', (select id from products where sku = 'SMP-CH-001'), 'quantity', 1))))`));
  sql(`update orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = '${order.order_id}'`);

  const app = spawn("npx", ["next", "start", "-p", String(PORT)], {
    env: { ...process.env, CUSTOMER_HOST: H.shop, STAFF_HOST: H.ocs, SUPER_ADMIN_HOST: H.ops, COURIER_HOST: H.courier },
    stdio: ["ignore", "pipe", "pipe"], detached: true,
  });
  const b = await chromium.launch({ args: ["--host-resolver-rules=MAP *.fantaf.test 127.0.0.1"] });
  const fresh = async () => (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
  try {
    for (let i = 0; i < 60; i++) { if ((await fetch(`http://127.0.0.1:${PORT}/`).catch(() => null))?.ok) break; await sleep(500); }

    // ---- customer address: shop only
    const s = await fresh();
    check((await s.goto(`${U("shop")}/`)).status() === 200, "abiye.site: the shop opens");
    check((await s.goto(`${U("shop")}/admin/login`)).status() === 404 && (await s.goto(`${U("shop")}/courier`)).status() === 404,
      "abiye.site: no admin and no courier app (not found)");

    // ---- staff address: admin only; Super Admin and couriers refused
    const st = await fresh();
    await st.goto(`${U("ocs")}/`);
    check(new URL(st.url()).pathname === "/admin/login", "ocs: opens the admin sign-in (no shop)");
    check(await tryLogin(st, U("ocs"), OWNER.email, OWNER.password), "ocs: a Super Admin cannot sign in here");
    check(await tryLogin(st, U("ocs"), courierEmail, "CourierE2E2026x"), "ocs: a courier cannot sign in here");
    const ops = await fresh();
    check(await tryLogin(ops, U("ops"), mgrEmail, "ManagerE2E2026x"), "operations: a manager cannot sign in here");
    check(Number(sql(`select count(*) from security_events where kind = 'admin_login_not_staff' and metadata->>'where' = 'wrong_address' and created_at > now() - interval '5 minutes'`)) >= 3,
      "wrong-address sign-ins are recorded as security events");

    const m = await fresh();
    await adminLogin(m, U("ocs"), mgrEmail, "ManagerE2E2026x");
    check(new URL(m.url()).host === `${H.ocs}:${PORT}` && new URL(m.url()).pathname.startsWith("/admin"), "ocs: a manager signs in");
    await m.goto(`${U("ocs")}/shop`);
    check(new URL(m.url()).pathname === "/admin", "ocs: shop pages are not served (back to the admin)");
    const o = await fresh();
    await adminLogin(o, U("ops"), OWNER.email, OWNER.password);
    // The service portal signs in with its own password (0180): its own browser, as on service.abiye.site.
    const os = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    os.on("dialog", (d) => d.accept());
    await serviceLogin(os, U("ops"), OWNER.email);
    check(new URL(o.url()).pathname.startsWith("/admin"), "operations: the Super Admin signs in");

    // ---- courier address: courier app only
    const c = await fresh();
    await adminLogin(c, U("courier"), courierEmail, "CourierE2E2026x", "/courier");
    check(new URL(c.url()).pathname === "/courier", "courier: a courier signs in and lands on their deliveries");
    await c.goto(`${U("courier")}/admin/orders`);
    check(new URL(c.url()).pathname === "/courier", "courier: the admin portal is not available");
    check((await c.locator("text=No deliveries assigned to you right now").count()) === 1, "courier: nothing assigned yet");
    const man = await c.evaluate(async (u) => (await fetch(u)).json(), `${U("courier")}/manifest.webmanifest`);
    check(/Courier/.test(man.name) && man.start_url === "/courier" && man.scope === "/" && man.display === "standalone"
      && man.icons.some((i) => i.purpose === "maskable"), `courier address installs its own app ("${man.name}", opens on the deliveries, sign-in stays in the app)`);
    check(await c.locator('meta[name="apple-mobile-web-app-title"]').getAttribute("content") === "Abiye Courier", "iPhone: Add to Home Screen name is “Abiye Courier”");
    check(await c.evaluate(async (base) => (await fetch(`${base}/sw.js`)).ok && (await fetch(`${base}/offline`)).ok, U("courier")),
      "courier address serves the app's background script and offline page (needed to install)");
    check(await c.locator("[data-testid=courier-install]").count() === 1, "courier app shows the Install card (until installed)");

    // ---- courier goes on duty for the order's city
    const fee = sql(`select fee_etb from delivery_zones where id = '${zone}'`);

    const etbText = `${Number(fee).toLocaleString("en-US")} ETB`;
    check(await c.locator("[data-testid=courier-home-map]").count() === 1 && await c.locator("header [data-testid=start-work]").count() === 0,
      "Home is the map; Start work is not in the top bar");
    check(await c.locator("[data-testid=no-vehicle]").count() === 1 && await c.locator("[data-testid=start-work]").count() === 0,
      "no vehicle: the courier cannot start work (asked to get one from the office)");
    // Staff with the Vehicles permission give the courier a bicycle (no details needed).
    await o.goto(`${U("ops")}/admin/app-users/${courierId}?tab=vehicle`);
    check(await o.locator("[data-testid=courier-no-vehicle]").count() === 1, "App users: the courier is shown without a vehicle");
    await o.selectOption("[data-testid=vehicle-select]", "new_bicycle");
    await o.click("button:has-text('Give vehicle')");
    await toast(o, "Bicycle added");
    check(sql(`select vehicle from courier_profiles where profile_id = '${courierId}'`) === "bicycle"
      && sql(`select count(*) from vehicles where assigned_to = '${courierId}' and kind = 'bicycle' and plate_number is null`) === "1",
      "Super Admin gives a bicycle (no details): it is the courier's vehicle");
    // ---- Admin → App sounds: every app sound in one place; upload the going-online sound (real audio only)
    await o.goto(`${U("ops")}/admin/app-sounds`);
    check(await o.locator("[data-sound]").count() === 4 && await o.locator("[data-testid=sound-builtin-courier_online]").count() === 1,
      "App sounds: courier ring, online, offline and Business new order (built-in until a file is uploaded)");
    check(await o.locator("a[href='/admin/couriers?tab=ringtone']").count() === 0, "the ringtone is not on Couriers & delivery any more (one place)");
    const online = o.locator("[data-sound=courier_online]");
    await online.locator("input[type=file]").setInputFiles({ name: "fake.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("not audio at all") });
    await online.locator("button:has-text('Upload sound')").click();
    await toast(o, "not an MP3");
    await online.locator("input[type=file]").setInputFiles({ name: "online.mp3", mimeType: "audio/mpeg", buffer: Buffer.concat([Buffer.from("ID3"), Buffer.alloc(2000)]) });
    await online.locator("button:has-text('Upload sound')").click();
    await toast(o, "Going online: saved");
    await o.waitForSelector("[data-testid=sound-player-courier_online]");
    check(sql(`select value->>'courier_online' like 'sounds/%.mp3' from website_settings where key = 'app_sounds'`) === "t"
      && sql(`select count(*) from audit_logs where action = 'app_sound_set' and created_at > now() - interval '5 minutes'`) !== "0", "uploaded sound saved and logged");
    await c.reload();
    check((await c.locator("[data-testid=my-vehicle]").innerText()).includes("Bicycle"), "courier app: “Your vehicle: Bicycle”");
    check(await c.locator("input[name=zone]").count() === 0 && (await c.locator("[data-testid=duty-panel] [data-testid=start-work]").innerText()).includes("Start work"),
      "start work: the big round button in the middle of Home (no cities to tick)");
    await fakeGeo(c);
    await c.reload();
    await c.click("[data-testid=start-work]");
    await c.waitForSelector("[data-testid=start-work-error]");
    check((await c.locator("[data-testid=start-work-error]").innerText()).includes("Location is blocked"), "location not allowed: the courier cannot start work");
    check(sql(`select coalesce(on_duty, false) from courier_profiles where profile_id = '${courierId}'`) !== "t", "…and stays off duty");
    await c.evaluate(() => localStorage.setItem("__geo", "ok"));
    await c.click("[data-testid=start-work]");
    await c.waitForSelector("[data-testid=duty-panel] button:has-text('Go off duty')", { timeout: 15000 }).catch(async () => { throw new Error(`start work: ${await c.locator("[data-testid=start-work-error]").innerText().catch(() => "no error shown")} @ ${c.url()}`); });
    const panel = await c.locator("[data-testid=duty-panel]").innerText();
    check(panel.includes("You're online") && !panel.includes(" km") && await c.locator("[data-testid=duty-status]").count() === 0
      && !(await c.locator("body").innerText()).includes("Location on") && !panel.includes("Changed phone"),
      "location allowed: on duty — the middle shows You're online + Go off duty only (no explanation texts)");
    check(await c.locator("[data-testid=courier-home-map][data-me='9.0301,38.7401']").count() === 1, "going online reads the phone's current position and shows it on the map");
    check(await c.evaluate(() => document.documentElement.dataset.lastSound) === "online:file", "going online plays the going-online sound (the file from Admin → App sounds)");
    await c.click("[data-testid=go-off-duty]");
    await c.waitForSelector("[data-testid=duty-panel] [data-testid=start-work]", { timeout: 15000 });
    check(await c.evaluate(() => document.documentElement.dataset.lastSound) === "offline"
      && sql(`select on_duty from courier_profiles where profile_id = '${courierId}'`) === "f", "Go off duty: off duty with the going-offline sound (built-in)");
    await c.click("[data-testid=start-work]");
    await c.waitForSelector("[data-testid=duty-panel] [data-testid=go-off-duty]", { timeout: 15000 });
    await o.locator("[data-sound=courier_online] button:has-text('Use the built-in sound')").click();
    await toast(o, "Going online: built-in sound");
    check(sql(`select value ? 'courier_online' from website_settings where key = 'app_sounds'`) === "f", "App sounds: back to the built-in sound");
    check(sql(`select round(last_lat::numeric, 4) || ',' || (duty_device is not null) from courier_profiles where profile_id = '${courierId}'`) === "9.0301,true",
      "start work stores this phone's location and the phone");
    check(sql(`select count(*) from notifications_outbox where event_type = 'admin_action' and payload->>'action' = 'courier_on_duty' and created_at > now() - interval '5 minutes'`) === "0",
      "going on duty is not a Telegram alert");
    await o.goto(`${U("ops")}/admin/couriers`);
    check((await o.locator("[data-testid=online-couriers]").innerText()).includes("Test Courier") && await o.locator("[data-testid=online-couriers] [data-testid=courier-location]").count() >= 1,
      "admin: Online now shows the courier and their location");

    // ---- manager: Couriers & delivery → Dispatch shows the order and the on-duty courier; assign there
    await m.goto(`${U("ocs")}/admin/couriers?tab=dispatch`);
    const row = m.locator("[data-testid=dispatch-list] li", { hasText: order.order_number });
    check(await row.count() === 1 && (await row.locator(`select[name=courier] option[value="${courierId}"]`).innerText()).startsWith("● Test Courier")
      && (await row.innerText()).includes("on duty (rung by distance to the shop)") && (await row.innerText()).includes(`Courier pay ${etbText}`),
      "Dispatch: order waiting, courier on duty (●), courier pay = the delivery price (no commission set)");
    await row.locator("select[name=courier]").selectOption(courierId);
    await row.locator("button:has-text('Assign')").click();
    await toast(m, "Courier assigned");
    await c.reload();
    await c.waitForSelector("[data-testid=ringing]", { timeout: 10000 });
    check(true, "courier app rings: “New delivery!” banner");
    {
      const dot = await c.locator("[data-testid=app-menu-dot]").count();
      await openMenu(c);
      const badge = (await c.locator("[data-testid=menu-settings-badge]").innerText()).trim();
      check(badge === "1" && dot === 1 && await c.locator("[data-testid=menu-notifications]").count() === 0
        && await c.locator("[data-testid=menu-home] svg.lucide-house").count() === 1,
        "courier: Notifications are in Settings (unread on Settings: 1, dot on ☰); Home has the house icon");
      if (badge !== "1" || dot !== 1) console.log("  badge", badge, "dot", dot);
      await c.keyboard.press("Escape");
    }
    await c.click("[data-testid=ringing]");
    await c.reload();
    check(await c.locator("[data-testid=ringing]").count() === 0, "tapping the banner stops the ringing");
    await c.goto(`${U("courier")}/courier/settings`);
    await c.click("[data-testid=settings-notifications]");
    await c.waitForURL(/\/courier\/notifications/);
    check((await c.locator("[data-testid=courier-notifications]").innerText()).includes(`New delivery: ${order.order_number}`), "courier: “New delivery” notification");
    // delete one (bin / swipe left) and clear all
    const courierIdForNotes = sql(`select courier_id from orders where id = '${order.order_id}'`);
    sql(`insert into courier_notifications (courier_id, kind, title) values ('${courierIdForNotes}', 'payout', 'E2E note A'), ('${courierIdForNotes}', 'payout', 'E2E note B')`);
    await c.reload();
    const noteA = c.locator("[data-testid=courier-notification]", { hasText: "E2E note A" });
    const box = await noteA.boundingBox();
    if (box) {
      // swipe left with touch-like pointer events
      const y = box.y + box.height / 2;
      await noteA.locator("> div").dispatchEvent("pointerdown", { pointerType: "touch", clientX: box.x + box.width - 20, clientY: y, isPrimary: true });
      for (let i = 1; i <= 6; i++) await noteA.locator("> div").dispatchEvent("pointermove", { pointerType: "touch", clientX: box.x + box.width - 20 - i * 30, clientY: y, isPrimary: true });
      await noteA.locator("> div").dispatchEvent("pointerup", { pointerType: "touch", clientX: box.x + box.width - 200, clientY: y, isPrimary: true });
    }
    await c.waitForSelector("[data-testid=courier-notification]:has-text('E2E note A')", { state: "detached" });
    await sleep(800);
    check(sql(`select count(*) from courier_notifications where title = 'E2E note A'`) === "0", "courier: swipe left deletes a notification");
    await c.locator("[data-testid=courier-notification]", { hasText: "E2E note B" }).locator("[data-testid=delete-notification]").click();
    await c.waitForSelector("[data-testid=courier-notification]:has-text('E2E note B')", { state: "detached" });
    await sleep(800);
    check(sql(`select count(*) from courier_notifications where title = 'E2E note B'`) === "0", "courier: the bin button deletes a notification");
    const code = sql(`select delivery_code from orders where id = '${order.order_id}'`);
    check(/^\d{4}$/.test(code), "assigned: a 4-digit delivery code is made");

    await c.goto(`${U("courier")}/courier`);
    check(await c.locator("[data-testid=delivery]", { hasText: order.order_number }).locator("[data-testid=being-prepared]").count() === 1
      && await c.locator("[data-testid=delivery]", { hasText: order.order_number }).locator("button:has-text('Picked up')").count() === 0,
      "courier: “Being prepared” — no pick-up button until the office marks it packed");
    // ---- office, one progress panel: start preparing (staff), then packed + courier → the courier can pick it up
    await m.goto(`${U("ocs")}/admin/orders/${order.order_id}`);
    await m.locator("[data-testid=next-step] button:has-text('Start preparing')").click();
    await toast(m, "Preparing");
    await m.locator("[data-testid=next-step] button:has-text('Packed')").click();
    await toast(m, "Marked ready");
    check(sql(`select (ready_at is not null) || ' ' || (assigned_to is not null) || ' ' || status from orders where id = '${order.order_id}'`) === "true true processing",
      "order page: Start preparing → Packed — hand to courier (staff and courier recorded)");

    // ---- customer: the PIN is there before the courier comes (order page and My orders)
    {
      const cu0 = await fresh();
      await loginCustomer(cu0, U("shop"), custEmail, "CustomerE2E2026x");
      await cu0.goto(`${U("shop")}/order-success/${order.order_id}`);
      check((await cu0.locator("[data-testid=delivery-code]").innerText()).includes(code), "customer sees the delivery PIN before pickup (order page)");
      await cu0.goto(`${U("shop")}/account/orders`);
      check((await cu0.locator("[data-testid=order-pin]").first().innerText()).includes(code), "customer sees the delivery PIN in My orders");
      await cu0.context().close();
    }

    // ---- courier: sees it, picks it up
    await c.goto(`${U("courier")}/courier`);
    const card = c.locator("[data-testid=delivery]", { hasText: order.order_number });
    const cardText = await card.innerText();
    check(cardText.includes("Bole, House 12") && cardText.includes("Blue gate") && (await card.locator('a[href="tel:+251911445566"]').count()) === 1,
      "courier sees address, note and a call button");
    await card.locator("button:has-text('Picked up')").click();
    await toast(c, "Picked up");
    check(sql(`select status from orders where id = '${order.order_id}'`) === "out_for_delivery", "picked up → out for delivery");

    // ---- customer: the delivery code on their order page (shop address)
    const cu = await fresh();
    await loginCustomer(cu, U("shop"), custEmail, "CustomerE2E2026x");
    await cu.goto(`${U("shop")}/order-success/${order.order_id}`);
    check((await cu.locator("[data-testid=delivery-code]").innerText()).includes(code), "customer sees the delivery code while the order is on its way");
    globalThis.__cu = cu;

    // ---- courier: wrong code, then the right one
    await c.goto(`${U("courier")}/courier`);
    const card2 = c.locator("[data-testid=delivery]", { hasText: order.order_number });
    await card2.locator("input[name=code]").fill(code === "0000" ? "1111" : "0000");
    await card2.locator("button:has-text('Delivered')").click();
    await toast(c, "That code is not right");
    check(sql(`select delivery_code_tries || ':' || status from orders where id = '${order.order_id}'`) === "1:out_for_delivery", "wrong code: refused (try counted)");
    await card2.locator("input[name=code]").fill(code);
    await card2.locator("button:has-text('Delivered')").click();
    await toast(c, "Delivered");
    check(sql(`select status || ':' || (delivered_at is not null) from orders where id = '${order.order_id}'`) === "completed:true", "right code: delivered → completed");
    await c.reload();
    {
      const txt = await c.locator("main").innerText();
      const n = await c.locator(`text=${order.order_number}`).count();
      check(!txt.includes("Bole, House 12") && n === 1, "after delivery: listed as delivered, address no longer shown");
      if (txt.includes("Bole, House 12") || n !== 1) console.log("  count", n, "addr", txt.includes("Bole, House 12"));
    }
    await c.goto(`${U("courier")}/courier/earnings`);
    check((await c.locator("[data-testid=earning-cards]").innerText()).includes(etbText) && (await c.locator("[data-testid=earnings-list]").innerText()).includes(order.order_number),
      `courier: Earnings shows the delivery (${etbText} = the city price, to be paid)`);
    await c.goto(`${U("courier")}/courier`);
    await openMenu(c);
    check(await c.locator("[data-testid=app-menu-user-id]").count() === 0 && (await c.locator("[data-testid=app-menu-name]").innerText()).length > 0, "side menu: name at the top (no User ID there)");
    await c.click("[data-testid=app-menu-details]");
    await c.waitForURL(/\/courier\/profile$/);
    check((await c.locator("[data-testid=profile-user-id]").innerText()).includes(sql(`select private.member_of('${courierId}')`)), "Personal details show the User ID");
    check(await c.locator("select[name=vehicle]").count() === 0 && (await c.locator("[data-testid=courier-vehicle]").innerText()).includes("Bicycle"),
      "Personal details: vehicle shown, the courier cannot change it (set by the office)");
    await c.click("[data-testid=edit-phone] summary");
    await edit(c, "input[name=phone]");
    await c.fill("input[name=phone]", "0911556677");
    await c.click("button:has-text('Save')");
    await toast(c, "Details saved");
    check(sql(`select phone from courier_profiles where profile_id = '${courierId}'`) === "+251911556677", "courier: phone saved");

    // ---- Super Admin: vehicle & documents, HR details (App users → courier)
    await o.goto(`${U("ops")}/admin/couriers/${courierId}`);
    check(await o.locator("[data-testid=courier-app-user-link]").count() === 1, "courier page links to App users for the account");
    await o.goto(`${U("ops")}/admin/app-users/${courierId}?tab=vehicle`);
    check((await o.locator("[data-testid=courier-vehicle]").innerText()).includes("Bicycle"), "App users: the courier's vehicle is shown");
    await edit(o, "input[name=licence_number]");
    await o.fill("input[name=licence_number]", "dl-5544");
    await o.fill("input[name=licence_expiry]", "2028-06-30");
    await o.click("form:has(input[name=licence_number]) button:has-text('Save')");
    await toast(o, "Courier saved");
    check(sql(`select licence_number || ' ' || licence_expiry from courier_profiles where profile_id = '${courierId}'`) === "DL-5544 2028-06-30", "Super Admin: driving licence saved");
    await o.goto(`${U("ops")}/admin/staff/${courierId}`);
    await o.waitForURL(/\/admin\/app-users\//);
    check(true, "a courier's old Staff HR link opens App users");
    await o.goto(`${U("ops")}/admin/app-users/${courierId}?tab=hr`);
    await edit(o, "input[name=fayda_number]");
    await o.fill("input[name=fayda_number]", "123456789012");
    await o.fill("input[name=passport_number]", "ep1234567");
    await o.fill("input[name=job_title]", "Courier");
    await o.click("button:has-text('Save HR details')");
    await toast(o, "HR details saved");
    check(sql(`select fayda_number || ' ' || passport_number from staff_hr where profile_id = '${courierId}'`) === "123456789012 EP1234567", "HR details (Fayda, passport) saved");

    // ---- Super Admin: delivery discount steps by purchase amount
    await o.goto(`${U("ops")}/admin/couriers?tab=delivery`);
    await edit(o, "input[name=amount_0]");
    await o.fill("input[name=amount_0]", "10000");
    await o.fill("input[name=pct_0]", "30");
    await o.fill("input[name=amount_1]", "5000");
    await o.fill("input[name=pct_1]", "10");
    await o.click("button:has-text('Save discounts')");
    await toast(o, "Delivery discounts saved");
    check(sql(`select value->'delivery_discounts' from website_settings where key = 'delivery'`).replace(/\s/g, "") === '[{"percent":10,"min_amount_etb":5000},{"percent":30,"min_amount_etb":10000}]',
      "Super Admin: delivery discount steps by purchase amount saved (sorted)");
    sql(`update website_settings set value = value || '{"delivery_discounts": []}' where key = 'delivery'`);

    // ---- Super Admin (operations): courier page shows the unpaid delivery; paid from Finance after the pay period
    await o.goto(`${U("ops")}/admin/couriers/${courierId}`);
    check((await o.locator("[data-testid=unpaid-list]").innerText()).includes(order.order_number), "Super Admin: the courier's unpaid delivery");
    await c.goto(`${U("courier")}/courier/earnings`);
    check((await c.locator("[data-testid=payout-schedule]").innerText()).includes("Next payment"), "courier app: next pay day shown");
    sql(`update courier_earnings set earned_at = earned_at - interval '40 days' where courier_id = '${courierId}'`);
    await o.goto(`${U("ops")}/admin/finance?tab=couriers`);
    const fc = o.locator(`[data-testid=finance-courier-${courierId}]`);
    check((await fc.locator("[data-testid=finance-due]").innerText()).replace(/\s/g, "").includes(String(Number(fee))), "Finance: the courier's net for the last pay period");
    await fc.locator("summary:has-text('Add bank account')").click();
    await fc.locator("input[name=bank_name]").fill("Awash Bank");
    await fc.locator("input[name=account_holder]").fill(`Courier ${RUN}`);
    await fc.locator("input[name=account_number]").fill("0130 555 1234");
    await fc.locator("button:has-text('Save bank account')").click();
    await toast(o, "Bank account saved");
    o.on("dialog", (d) => d.accept());
    await fc.locator("[data-testid=finance-bank]").filter({ hasText: "0130 555 1234" }).waitFor();
    await fc.locator("input[name=reference]").fill("CASH-001");
    await fc.locator("button:has-text('Confirm payment made')").click();
    await toast(o, `Payment of ${Number(fee)} ETB`);
    check(sql(`select bank_snapshot->>'bank_name' from courier_payouts where courier_id = '${courierId}'`) === "Awash Bank", "Finance: payment recorded with the bank account used");
    await c.goto(`${U("courier")}/courier/earnings`);
    check(await c.locator("text=All payouts").count() === 0, "My pay does not repeat the payouts (they are in Payouts & bank only)");
    await openMenu(c);
    await c.click("[data-testid=menu-payments]");
    await c.locator("[data-testid=payment-history]").waitFor();
    const ch = `${await c.locator("[data-testid=my-bank]").innerText()} ${await c.locator("[data-testid=payment-history]").innerText()}`;
    check(ch.includes("CASH-001") && ch.includes("For earnings up to") && ch.includes("ending 1234") && !ch.includes("0130 555"), "courier app: payment history with period, reference and bank (last 4 digits)");
    await c.click("[data-testid=payment-history] summary");
    check((await c.locator("[data-testid=payment-history]").innerText()).includes(order.order_number), "courier app: which deliveries the payment covered");
    // the saved bank account is locked: the courier sends a change request; Finance checks and approves it
    const lockedBank = c.locator("[data-testid=bank-locked]");
    check((await lockedBank.innerText()).includes("Locked"), "courier app: saved bank account is locked");
    await lockedBank.locator("summary").click();
    await lockedBank.locator("input[name=bank_name]").fill("Dashen Bank");
    await lockedBank.locator("input[name=account_holder]").fill(`Courier ${RUN}`);
    await lockedBank.locator("input[name=account_number]").fill("5000 1111 2222");
    await lockedBank.locator("textarea[name=reason]").fill("I moved my salary account");
    await lockedBank.locator("button:has-text('Send request to Abiye')").click();
    await toast(c, "sent to Abiye");
    check(sql(`select account_number from payee_banks where party = 'courier' and ref_id = '${courierId}'`) === "0130 555 1234", "courier app: a change request does not change the account");
    await openMenu(c);
    await c.click("[data-testid=requests-link]");
    check((await c.locator("[data-testid=request]").first().getAttribute("data-status")) === "pending", "courier app: request waiting under Help & tickets");
    const bankTicket = sql(`select id from support_tickets where source = 'courier' and user_id = '${courierId}' and request_kind = 'bank_change' order by created_at desc limit 1`);
    check(sql(`select level || ':' || status from support_tickets where id = '${bankTicket}'`) === "1:open", "the bank request is a ticket in the L1 queue");
    await os.goto(`${U("ops")}/service/queues`);
    check(await os.locator(`[data-testid=queue-ticket][data-source=courier]`).count() >= 1, "Admin → Ticket queues: courier ticket listed in L1");
    await os.goto(`${U("ops")}/service/customer/${bankTicket}`);
    const br = os.locator(`[data-testid=ticket-request][data-kind=bank_change]`);
    const cmp = await br.locator("[data-testid=bank-compare]").innerText();
    check(cmp.includes("0130 555 1234") && cmp.includes("5000 1111 2222"), "Admin ticket: current and new account side by side (Finance)");
    await br.locator("button:has-text('Approve — use the new account')").click();
    await toast(os, "approved");
    check(sql(`select bank_name || ':' || account_number from payee_banks where party = 'courier' and ref_id = '${courierId}'`) === "Dashen Bank:5000 1111 2222", "Finance approves: the new account is used");
    await os.reload();
    check((await os.locator("[data-testid=priority]").first().getAttribute("data-priority")) === "2", "bank change request: automatic priority P2");
    await os.selectOption("[data-testid=move-level]", "2");
    await os.fill("[data-testid=esc-done]", "Checked the payee record and the approval; approved once");
    check(await os.locator("[data-testid=escalation-template] [data-testid=esc-expected]").count() === 1, "escalating shows the escalation template");
    await os.fill("[data-testid=esc-expected]", "Please check why the old account was saved twice");
    await os.click("[data-testid=move-ticket] button:has-text('Escalate ticket')");
    await toast(os, "Moved to L2");
    check(sql(`select level || ':' || status || ':' || (select count(*) from support_ticket_messages m where m.ticket_id = t.id and m.internal and m.body like 'Moved from L1 to L2: ESCALATION%Troubleshooting already done: Checked the payee%Expected from L2 (why escalate): Please check why%') from support_tickets t where id = '${bankTicket}'`) === "2:open:1",
      "L1 escalates the ticket to L2 (Engineering) with the escalation template (done + expected) as an internal note");
    // one chat per ticket: staff and courier write in the same thread; no courier notification — a red dot on Profile instead
    await os.fill("[data-testid=chat-input]", "Please confirm the new account holder name");
    await os.click("[data-testid=chat-send]");
    await os.waitForSelector("[data-testid=chat-message][data-from=staff]:has-text('confirm the new account holder')");
    await os.fill("[data-testid=chat-input]", "Is it the same as on your ID?");
    await os.press("[data-testid=chat-input]", "Enter");
    await os.waitForSelector("[data-testid=chat-message][data-from=staff]:has-text('same as on your ID')");
    // 0182: internal notes are a separate list, not part of the chat
    await os.click("[data-testid=note-add]");
    await os.fill("[data-testid=note-input]", "Staff only: compare with the HR file");
    await os.click("[data-testid=note-save]");
    await os.waitForSelector("[data-testid=note]:has-text('compare with the HR file')");
    check(sql(`select count(*) from courier_notifications where ticket_id = '${bankTicket}'`) === "0", "no courier notification for ticket answers");
    await c.goto(`${U("courier")}/courier`);
    check(await c.locator("[data-testid=app-menu-dot]").count() === 1, "courier app: red dot on ☰ for the unread answers");
    await openMenu(c);
    check((await c.locator("[data-testid=requests-link-badge]").innerText()).trim() !== "", "menu → Support shows the new answers");
    await c.click("[data-testid=requests-link]");
    await c.click(`a[href="/courier/requests/${bankTicket}"]`);
    await c.waitForURL(new RegExp(`/courier/requests/${bankTicket}`));
    const cchat = await c.locator("[data-testid=chat-messages]").innerText();
    check(cchat.includes("confirm the new account holder") && cchat.includes("same as on your ID") && !cchat.includes("HR file"),
      "courier: the ticket chat shows both answers (no internal note)");
    check((await c.locator("[data-testid=chat-handler]").innerText()).startsWith("Chat with Abiye"), "courier sees who is handling the chat");
    await c.fill("[data-testid=chat-input]", "Yes, exactly as on my ID card");
    await c.press("[data-testid=chat-input]", "Enter");
    await c.waitForSelector("[data-testid=chat-message]:has-text('exactly as on my ID card')");
    await os.waitForSelector("[data-testid=chat-message][data-from=partner]:has-text('exactly as on my ID card')", { timeout: 20000 });
    check(true, "the courier's reply appears in the staff chat by itself within seconds");
    await c.goto(`${U("courier")}/courier`);
    await openMenu(c);
    check(await c.locator("[data-testid=requests-link-badge]").count() === 0, "opening the chat clears the support badge");
    await c.keyboard.press("Escape");
    await c.goto(`${U("courier")}/courier/requests`);
    await c.reload();
    check((await c.locator("[data-testid=request]").first().getAttribute("data-status")) === "approved", "courier app: sees the request approved");

    // ---- English / Amharic switch (courier app), remembered on the phone
    await c.goto(`${U("courier")}/courier`);
    await openMenu(c);
    await c.click("[data-testid=app-lang-am]");
    await c.waitForSelector("[data-testid=app-lang][data-lang=am]");
    const amNav = await c.locator("[data-testid=app-menu] nav").innerText();
    check(amNav.includes("መነሻ") && amNav.includes("ክፍያዬ") && amNav.includes("ቅንብሮች"), "courier app in Amharic: the menu is in Amharic");
    await c.goto(`${U("courier")}/courier/payments`);
    check((await c.locator("h1").innerText()) === "ክፍያዎች እና ባንክ" && (await c.locator("[data-testid=my-bank]").innerText()).includes("ተቆልፏል"),
      "courier app in Amharic: Payouts & bank is in Amharic");
    await c.goto(`${U("courier")}/courier/requests/${bankTicket}`);
    check((await c.locator("[data-testid=chat-handler]").innerText()).includes("ጋር ውይይት") && (await c.locator("[data-testid=ticket-template]").innerText()).includes("ቅድሚያ"),
      "courier app in Amharic: ticket and chat are in Amharic");
    await openMenu(c);
    await c.click("[data-testid=app-lang-en]");
    await c.waitForSelector("[data-testid=app-lang][data-lang=en]");
    await c.keyboard.press("Escape");
    check((await c.locator("[data-testid=chat-handler]").innerText()).startsWith("Chat with Abiye"), "courier app: back to English");
    await o.goto(`${U("ops")}/admin/couriers/${courierId}`);
    check(sql(`select count(*) || ':' || sum(amount_etb) from courier_payouts where courier_id = '${courierId}'`) === `1:${fee}`, "payment recorded");

    // ---- Super Admin: deduction for the courier, refund for the customer (money back to their balance)
    await o.locator("[data-testid=unpaid-list], body").first().waitFor();
    await o.selectOption("select[name=sign]", "minus");
    await o.fill("input[name=amount]", "10");
    await o.fill("form:has(select[name=sign]) input[name=reason]", "Late delivery penalty");
    await o.click("form:has(select[name=sign]) button:has-text('Record')");
    await toast(o, "Deduction of 10 ETB recorded");
    check(sql(`select amount_etb from courier_earnings where courier_id = '${courierId}' and kind = 'adjustment'`) === "-10.00", "courier deduction recorded (next payment)");
    await o.goto(`${U("ops")}/admin/orders/${order.order_id}`);
    await o.click("[data-testid=refund-panel] summary");
    await o.fill("[data-testid=refund-panel] input[name=amount]", "100");
    await o.selectOption("[data-testid=refund-panel] select[name=reason_kind]", "damaged");
    await o.fill("[data-testid=refund-panel] input[name=reason]", "Charger arrived broken");
    await o.selectOption("[data-testid=refund-panel] select[name=method]", "wallet");
    await o.click("[data-testid=refund-panel] button:has-text('Record refund')");
    await toast(o, "Refund recorded");
    check(sql(`select refunded_etb from orders where id = '${order.order_id}'`) === "100.00" && sql(`select count(*) from wallet_ledger where order_id = '${order.order_id}' and kind = 'refund'`) === "1",
      "Super Admin refunds 100 ETB to the customer's balance");
    await globalThis.__cu.goto(`${U("shop")}/order-success/${order.order_id}`);
    check((await globalThis.__cu.locator("[data-testid=refunds]").innerText()).includes("100"), "the customer sees the refund on their order page");
    const xl = await o.evaluate(async (u) => { const r = await fetch(u); return `${r.status} ${r.headers.get("content-type")}`; },
      `${U("ops")}/admin/exports/download?kind=courier_orders&from=2026-01-01&to=2030-12-31&courier=${courierId}`);
    check(xl.startsWith("200 application/vnd.openxmlformats"), "Super Admin downloads the courier orders Excel");
    await c.goto(`${U("courier")}/courier/payments`);
    check((await c.locator("main").innerText()).includes("CASH-001"), "courier sees the payment (with the reference) under Payouts & bank");
    check(sql(`select string_agg(payload->>'step', ',' order by id) from notifications_outbox where event_type = 'delivery_update' and payload->>'order_id' = '${order.order_id}'`)
      === "", "delivery steps are not sent to staff Telegram (0141: status is shown in the admin only)");
    await m.goto(`${U("ocs")}/admin/orders/${order.order_id}`);
    check((await m.locator("[data-testid=order-progress]").innerText()).includes("Delivered (customer's PIN)"), "admin order page: every step ticked in one progress panel");

    // ---- change password page (staff / admin / courier): email + current password + code + new password twice
    const sp = await fresh();
    check((await sp.goto(`${U("shop")}/admin/password`)).status() === 404, "abiye.site: no staff password page");
    await sp.goto(`${U("courier")}/admin/password`);
    check(new URL(sp.url()).pathname === "/admin/password", "courier address: the change-password page opens without signing in");
    const secret = JSON.parse(require("fs").readFileSync(require("path").join(require("os").tmpdir(), "abiye-e2e-totp.json"), "utf8"))[mgrEmail];
    const fillPw = async (code, next) => {
      await sp.goto(`${U("ocs")}/admin/password?by=staff`);
      await sp.fill("#pc-email", mgrEmail);
      await sp.fill("#pc-current", "ManagerE2E2026x");
      await sp.fill("#pc-code", code);
      await sp.fill("#pc-new", next);
      await sp.fill("#pc-confirm", next);
      await sp.click("form button[type=submit]:has-text('Save')");
    };
    // Neutral password reset page: no roles named; Cancel and Save
    await sp.goto(`${U("ocs")}/admin/login`);
    await sp.click("a:has-text('Password reset')");
    await sp.waitForURL(/\/admin\/password$/);
    const pwText = (await sp.locator("main").innerText()).toLowerCase();
    check(pwText.includes("password reset") && !/admin|staff|courier|manager/.test(pwText) && await sp.locator("[data-testid=staff-reset-ask]").count() === 1,
      "password reset page (forgot: code by email) names no roles (admin, staff …)");
    await sp.click("[data-testid=password-switch]");
    await sp.waitForURL(/by=staff/);
    check(await sp.locator("form button[type=submit]:has-text('Save')").count() === 1 && await sp.locator("[data-testid=password-cancel]").count() === 1, "change with the current password: Cancel and Save");
    await sp.click("[data-testid=password-cancel]");
    await sp.waitForURL((u) => u.pathname === "/admin/password" && !u.search.includes("by=staff"));
    check(true, "Cancel goes back to where the person came from (the forgot-password form)");
    await fillPw("000000", "NewManager2026xY");
    await sp.waitForSelector("form [role=alert]");
    check((await sp.locator("form [role=alert]").innerText()).includes("not correct"), "wrong authenticator code: password not changed");
    await fillPw(await nextCode(mgrEmail, secret), "NewManager2026xY");
    await sp.waitForSelector("[data-testid=password-changed]", { timeout: 20000 });
    check(true, "right code: Done — password changed");
    await m.goto(`${U("ocs")}/admin/orders`);
    check(new URL(m.url()).pathname === "/admin/login", "the manager's open session was signed out everywhere");
    check(await tryLogin(sp, U("ocs"), mgrEmail, "ManagerE2E2026x") === false && (await sp.locator("text=Incorrect email or password").count()) === 1,
      "the old password no longer works");
    await adminLogin(sp, U("ocs"), mgrEmail, "NewManager2026xY");
    check(new URL(sp.url()).pathname.startsWith("/admin") && !new URL(sp.url()).pathname.startsWith("/admin/login"), "the new password works");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    await b.close();
    try { process.kill(-app.pid, "SIGTERM"); } catch {}
    sql(`update profiles set is_active = false where id in ('${courierId}', '${mgrId}')`);
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
