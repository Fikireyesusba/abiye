/**
 * 0154: shop location (owner searches the address or uses the phone's location; agents only see it), courier app sends
 * its location while on duty, the ring shows the distance to the shop, admin dispatch settings and courier locations.
 * Needs the server started with GEOCODER_URL=http://127.0.0.1:4610 (fake address search in fake-scanner.cjs).
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/courier-distance.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin, edit } = require("./_admin.cjs");
const { ensureCustomer } = require("./_customer.cjs");

const B = process.env.E2E_BASE ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PW = "DistanceE2E2026x";

(async () => {
  sql("delete from rate_limits");
  const user = async (role, name) => {
    const em = `${role}-${name.split(" ").pop().toLowerCase()}-dist-${RUN}@example.com`;
    const id = await ensureCustomer(em, PW);
    sql(`insert into profiles (id, full_name, role_id) select '${id}', '${name}', id from admin_roles where key = '${role}' on conflict (id) do nothing`);
    return { em, id };
  };
  const zone = sql("select id from delivery_zones where is_active order by sort_order limit 1");
  let shopId = null;
  let orderId = null;
  const b = await chromium.launch();
  const phone = (coords) => b.newContext({ viewport: { width: 390, height: 844 }, permissions: ["geolocation"], geolocation: coords });
  try {
    shopId = sql(`insert into partner_shops (name, slug, address_line, phone, zone_id) values ('Distance Shop ${RUN}', 'distance-${RUN}', 'Bole', '+251911000000', '${zone}') returning id`);
    const owner = await user("partner", "Distance Owner");
    const agent = await user("partner", "Distance Agent");
    sql(`insert into partner_staff (profile_id, shop_id, is_owner) values ('${owner.id}', '${shopId}', true), ('${agent.id}', '${shopId}', false)
         on conflict (profile_id) do update set shop_id = excluded.shop_id, is_owner = excluded.is_owner`);

    // ---- owner: search the address, save; then use the phone's location
    const op = await (await phone({ latitude: 9.0101, longitude: 38.7612 })).newPage();
    await adminLogin(op, B, owner.em, PW, "/business");
    await op.goto(`${B}/business/shop`);
    check(await op.locator("[data-testid=shop-location-search]").count() === 1, "owner: no location yet → the search opens");
    await op.fill("[data-testid=shop-location-search]", "Bole Medhanialem");
    await op.click("[data-testid=shop-location-find]");
    await op.waitForSelector("[data-testid=shop-location-result]");
    check(await op.locator("[data-testid=shop-location-result]").count() === 2, "address search lists matching places");
    await op.locator("[data-testid=shop-location-result]").first().click();
    await op.click("[data-testid=shop-location-save]");
    await op.waitForSelector("[data-testid=shop-location-saved]");
    check(sql(`select round(lat::numeric, 3) || ',' || round(lng::numeric, 3) || '|' || location_label from partner_shops where id = '${shopId}'`) === "8.996,38.787|Bole Medhanialem, Bole, Addis Ababa, Ethiopia",
      "chosen place saved (coordinates and address)");
    check((await op.locator("[data-testid=shop-location-saved]").innerText()).includes("Bole Medhanialem"), "saved location shown with an Open map link");
    await op.click("[data-testid=shop-location-change]");
    await op.click("[data-testid=shop-location-gps]");
    await op.waitForSelector("[data-testid=shop-location-pick]");
    await op.click("[data-testid=shop-location-save]");
    await op.waitForSelector("[data-testid=shop-location-saved]");
    check(sql(`select round(lat::numeric, 4) || ',' || round(lng::numeric, 4) || '|' || location_label from partner_shops where id = '${shopId}'`) === "9.0101,38.7612|Near Bole Medhanialem, Addis Ababa",
      "\"use my current location\": the phone's position saved, with the nearest address");
    check(sql(`select map_url like '%query=9.010100,38.761200' from partner_shops where id = '${shopId}'`) === "t", "checkout map link follows the saved location");

    // ---- agent: sees it, cannot change it
    const ap = await (await phone({ latitude: 9, longitude: 38.7 })).newPage();
    await adminLogin(ap, B, agent.em, PW, "/business");
    await ap.goto(`${B}/business/shop`);
    check(await ap.locator("[data-testid=shop-location-saved]").count() === 1 && await ap.locator("[data-testid=shop-location-change]").count() === 0,
      "agent sees the shop location but cannot change it");

    // ---- courier: location sent while on duty; the ring shows the distance
    const courier = await user("courier", "Distance Courier");
    sql(`insert into vehicles (kind, assigned_to) values ('bicycle', '${courier.id}')`);
    sql(`insert into courier_profiles (profile_id, on_duty, on_duty_since, available_zone_ids) values ('${courier.id}', true, now(), array['${zone}'::uuid])
         on conflict (profile_id) do update set on_duty = true, on_duty_since = now(), available_zone_ids = excluded.available_zone_ids`);
    const kp = await (await phone({ latitude: 9.0301, longitude: 38.7401 })).newPage();
    await adminLogin(kp, B, courier.em, PW, "/courier");
    await kp.goto(`${B}/courier`);
    await kp.waitForSelector("[data-testid=courier-location-on]", { state: "attached", timeout: 15000 });
    let stored = "";
    for (let i = 0; i < 20 && !stored; i++) { stored = sql(`select round(last_lat::numeric, 4) || ',' || round(last_lng::numeric, 4) from courier_profiles where profile_id = '${courier.id}' and last_lat is not null`); if (!stored) await sleep(500); }
    check(stored === "9.0301,38.7401", "courier app on duty: location shown as on and sent to Abiye");
    check(sql(`select duty_device is not null from courier_profiles where profile_id = '${courier.id}'`) === "t", "the phone that sends the location is the tracked phone");
    await kp.context().clearPermissions();
    await kp.reload();
    await kp.waitForSelector("[data-testid=courier-location-off]", { timeout: 15000 }).catch(() => {});
    check(await kp.locator("[data-testid=courier-location-off] [data-testid=courier-location-retry]").count() === 1
      && (await kp.locator("[data-testid=courier-location-off]").innerText()).includes("Go off duty"),
      "location turned off while on duty: the app is covered until it is on again (or Go off duty)");
    await kp.context().grantPermissions(["geolocation"]);
    await kp.click("[data-testid=courier-location-retry]");
    await kp.waitForSelector("[data-testid=courier-location-on]", { state: "attached", timeout: 15000 }).catch(() => {});
    check(await kp.locator("[data-testid=courier-location-off]").count() === 0, "location allowed again: the app opens");

    const cust = await ensureCustomer(`cust-dist-${RUN}@example.com`, PW);
    orderId = JSON.parse(sql(`set role service_role; select public.create_order_for_user('${cust}', jsonb_build_object('idempotency_key', gen_random_uuid(),
      'access_token_hash', encode(sha256(gen_random_uuid()::text::bytea), 'hex'), 'tracking_code_hash', encode(sha256(gen_random_uuid()::text::bytea), 'hex'),
      'locale', 'en', 'customer', jsonb_build_object('full_name', 'Distance Customer', 'phone', '+251911445577'),
      'fulfillment', jsonb_build_object('method', 'delivery', 'delivery_zone_id', '${zone}', 'address_line', 'Bole, House 3'),
      'items', jsonb_build_array(jsonb_build_object('type', 'product', 'product_id', (select id from products where sku = 'SMP-CH-001'), 'quantity', 1))))`)).order_id;
    sql(`update orders set courier_id = null where id = '${orderId}'`);
    sql(`insert into courier_offers (order_id, courier_id, expires_at, distance_km) values ('${orderId}', '${courier.id}', now() + interval '5 minutes', 2.4)`);
    await kp.goto(`${B}/courier`);
    check((await kp.locator("[data-testid=offer-distance]").innerText().catch(() => "")).includes("2.4 km"), "the ring shows how far the shop is");

    // ---- admin: dispatch settings, courier location, shop location, ring distance
    const a = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    await adminLogin(a, B, OWNER.email, OWNER.password);
    await a.goto(`${B}/admin/couriers?tab=dispatch`);
    await edit(a, "[data-testid=idle-minutes]");
    await a.fill("[data-testid=idle-minutes]", "40");
    await a.locator("[data-testid=idle-minutes]").locator("xpath=ancestor::form").locator("button[type=submit]").click();
    let saved = "";
    for (let i = 0; i < 20 && saved !== "40"; i++) { saved = sql("select value ->> 'idle_priority_minutes' from website_settings where key = 'courier'"); if (saved !== "40") await sleep(300); }
    check(saved === "40", "admin sets \"idle too long\" minutes");
    check(await a.locator("[data-testid=courier-location]").count() >= 1, "admin sees the location of couriers on duty");
    // the courier took the order and still has to collect from the shop → their way to the shop on the map
    sql(`update orders set courier_id = '${courier.id}', status = 'confirmed', picked_up_at = null where id = '${orderId}'`);
    sql(`insert into order_shop_parts (order_id, shop_id, subtotal_etb, commission_pct, commission_etb, payout_etb, status)
         values ('${orderId}', '${shopId}', 100, 10, 10, 90, 'ready') on conflict (order_id, shop_id) do update set status = 'ready'`);
    const pageErrors = [];
    a.on("pageerror", (e) => pageErrors.push(e.message));
    await a.goto(`${B}/admin/couriers?tab=map`);
    await a.waitForSelector("[data-testid=courier-map] .leaflet-tooltip", { timeout: 15000 });
    const tips = await a.locator("[data-testid=courier-map] .leaflet-tooltip").allInnerTexts();
    check(tips.includes("Distance Courier"), "map: the courier on duty is shown at their location (with the name)");
    check(await a.locator("[data-testid=courier-map] .leaflet-marker-icon").count() >= 1, "map: shops with a location are shown");
    check(await a.locator("[data-testid=courier-map] path.courier-route").count() === 1, "map: the courier's road route to the shop is drawn");
    const routeRow = await a.locator("[data-testid=courier-route-row]").first().innerText().catch(() => "");
    check(routeRow.includes("Distance Courier") && routeRow.includes("4.32 km") && routeRow.includes("~10 min"), `map: road distance and time to the shop listed (${routeRow.replace(/\s+/g, " ")})`);
    sql(`update order_shop_parts set status = 'collected', collected_at = now() where order_id = '${orderId}'`);
    await a.reload();
    await a.waitForSelector("[data-testid=courier-map] .leaflet-tooltip", { timeout: 15000 });
    check(await a.locator("[data-testid=courier-map] path.courier-route").count() === 0 && await a.locator("[data-testid=courier-route-row]").count() === 0,
      "map: collected from the shop → the route is gone");
    check(pageErrors.length === 0, `map: no page errors (${pageErrors.join(" | ")})`);
    await a.goto(`${B}/admin/partners/${shopId}`);
    check((await a.locator("[data-testid=shop-location-saved]").innerText()).includes("Near Bole Medhanialem"), "admin sees the shop location (and can change it)");
    await a.goto(`${B}/admin/orders/${orderId}`);
    check((await a.locator("[data-testid=offer-km]").innerText().catch(() => "")).includes("2.4 km"), "order page lists the distance of each ring");

    // ---- off duty: the location is removed
    sql(`update courier_profiles set on_duty = false where profile_id = '${courier.id}'`);
    check(sql(`select last_lat is null from courier_profiles where profile_id = '${courier.id}'`) === "t", "off duty → location removed");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    sql("update website_settings set value = value || '{\"idle_priority_minutes\": 45}' where key = 'courier'");
    if (orderId) sql(`delete from courier_offers where order_id = '${orderId}'; delete from order_shop_parts where order_id = '${orderId}'; update orders set status = 'cancelled' where id = '${orderId}'`);
    if (shopId) sql(`delete from partner_staff where shop_id = '${shopId}'; delete from partner_shops where id = '${shopId}'`);
    await b.close();
    console.log(results.join("\n"));
    const failed = results.filter((r) => r.startsWith("FAIL")).length;
    console.log(`\n${results.length - failed}/${results.length} passed`);
    process.exit(failed ? 1 : 0);
  }
})();
