/**
 * Online payment groundwork: switched off, Super Admin page, nothing changes for customers until a provider is connected.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/online-payment.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin } = require("./_admin.cjs");
const { ensureCustomer, loginCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);

(async () => {
  sql("delete from rate_limits where true; delete from app_terms where true; update online_payment_settings set enabled = false, provider = 'none', test_mode = true");
  const custEmail = `onlinepay-${RUN}@example.com`;
  const password = "OnlinePay2026xxyy";
  const custId = await ensureCustomer(custEmail, password);
  const zone = sql("select id from delivery_zones where is_active order by sort_order limit 1");
  const order = JSON.parse(sql(`set role service_role; select public.create_order_for_user('${custId}', jsonb_build_object('idempotency_key', gen_random_uuid(),
    'access_token_hash', encode(sha256(gen_random_uuid()::text::bytea), 'hex'), 'tracking_code_hash', encode(sha256(gen_random_uuid()::text::bytea), 'hex'),
    'locale', 'en', 'customer', jsonb_build_object('full_name', 'Online Pay Customer', 'phone', '+251911445577'),
    'fulfillment', jsonb_build_object('method', 'delivery', 'delivery_zone_id', '${zone}', 'address_line', 'Bole, House 12'),
    'items', jsonb_build_array(jsonb_build_object('type', 'product', 'product_id', (select id from products where sku = 'SMP-CH-001'), 'quantity', 1))))`));

  const b = await chromium.launch();
  try {
    // ---- Super Admin page
    const o = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await adminLogin(o, B, OWNER.email, OWNER.password);
    await o.goto(`${B}/admin`);
    check(await o.locator("nav a[href='/admin/online-payment']").count() > 0, "Super Admin sees “Online payment” in the menu");
    const res = await o.goto(`${B}/admin/online-payment`);
    check(res?.status() === 200, "the page opens");
    check(await o.locator("[data-testid=online-pay-status]").getAttribute("data-on") === "false", "online payment is OFF");
    for (const id of ["chapa", "telebirr", "santimpay", "arifpay"]) {
      check((await o.locator(`[data-testid=online-provider-${id}]`).innerText()).includes("Not yet"), `${id}: listed, not connected yet`);
    }
    const keys = await o.locator("[data-testid=online-provider-chapa]").innerText();
    check(keys.includes("CHAPA_SECRET_KEY") && keys.includes("✗"), "key names shown with ✓/✗ (no values)");
    check(await o.locator("[data-testid=online-pay-enabled] option[value=on]").isDisabled(), "“On” cannot be chosen before a provider is connected");
    check((await o.locator("body").innerText()).includes("No online payments yet."), "no online payments listed");


    // ---- even if the database says ON, nothing is offered while the provider is not connected
    sql("update online_payment_settings set enabled = true, provider = 'chapa'");
    const c = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await loginCustomer(c, B, custEmail, password, `/order-success/${order.order_id}`);
    await c.goto(`${B}/order-success/${order.order_id}`);
    check(await c.locator("text=Pay by bank transfer").count() > 0, "customer still sees bank transfer");
    check(await c.locator("[data-testid=online-pay]").count() === 0, "no “Pay online” while the provider is not connected");
    const hook = await fetch(`${B}/api/payments/webhook/chapa`, { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
    check(hook.status === 404, `webhook is closed (404, got ${hook.status})`);
    const unknown = await fetch(`${B}/api/payments/webhook/paypal`, { method: "POST", body: "{}" });
    check(unknown.status === 404, "unknown provider → 404");
    const back = await fetch(`${B}/api/payments/return/chapa?tx_ref=ABY-TEST-123456`, { redirect: "manual" });
    check(back.status === 303 && (back.headers.get("location") ?? "").endsWith("/account/orders"), "return address while closed → My orders");
    check(sql("select count(*) from payment_webhook_events") === "0" && sql("select count(*) from payment_transactions") === "0", "nothing was recorded");

    // ---- back off
    sql("update online_payment_settings set enabled = false, provider = 'none'");
    await o.goto(`${B}/admin/online-payment`);
    check(await o.locator("[data-testid=online-pay-status]").getAttribute("data-on") === "false", "back to OFF");
    check(sql(`select status from orders where id = '${order.order_id}'`) === "awaiting_payment", "the order is untouched");
  } finally {
    sql("update online_payment_settings set enabled = false, provider = 'none', test_mode = true");
    await b.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(failed ? `${failed} FAILED` : `all ${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
