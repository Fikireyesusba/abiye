/**
 * Shop Telegram end-to-end with a MOCK Telegram Bot API: the shop owner connects a group from the Business app,
 * the bot webhook links it (secret checked), a paid order sends the shop its products and prices.
 *   npm run build && NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/shop-telegram.smoke.cjs
 * Mutates the LOCAL database only.
 */
const http = require("http");
const { createHmac } = require("crypto");
const { spawn, execSync } = require("child_process");
const { chromium } = require("playwright");
const { adminLogin } = require("./_admin.cjs");
const { ensureCustomer } = require("./_customer.cjs");

if (!/127\.0\.0\.1|localhost/.test(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "")) throw new Error("Local Supabase only");
const PORT = 3109;
const MOCK_PORT = 4598;
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const H = { shop: "shop.fantaf.test", ocs: "ocs.fantaf.test", ops: "operations.fantaf.test", courier: "courier.fantaf.test", business: "business.fantaf.test" };
const U = (k) => `http://${H[k]}:${PORT}`;
const TOKEN = "7000000002:AAFakeShopsTokenForLocalTestsOnly_abcdefgh";
const SECRET = createHmac("sha256", TOKEN).update("abiye-shops-webhook-v1").digest("hex").slice(0, 64);
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 15000 });
async function waitFor(fn, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await sleep(300); }
  return false;
}

const received = [];
const mock = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const m = req.url.match(/^\/bot([^/]+)\/(\w+)$/);
    const entry = { token: m?.[1], method: m?.[2] };
    try { Object.assign(entry, JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch {}
    received.push(entry);
    res.writeHead(entry.token === TOKEN ? 200 : 401, { "content-type": "application/json" });
    if (entry.token !== TOKEN) return res.end(JSON.stringify({ ok: false, description: "Unauthorized" }));
    if (entry.method === "getMe") return res.end(JSON.stringify({ ok: true, result: { id: 7000000002, is_bot: true, username: "abiye_shops_test_bot" } }));
    res.end(JSON.stringify({ ok: true, result: true }));
  });
});

(async () => {
  await new Promise((r) => mock.listen(MOCK_PORT, "127.0.0.1", r));
  sql("delete from rate_limits where true");
  sql(`update website_settings set value = value || '{"selling": true}' where key = 'marketplace'`);
  const shopName = `TG Shop ${RUN}`;
  const ownerEmail = `tgowner-${RUN}@example.com`;
  const ownerId = await ensureCustomer(ownerEmail, "PartnerE2E2026x");
  sql(`insert into profiles (id, full_name, role_id) select '${ownerId}', 'TG Owner', id from admin_roles where key = 'partner'`);
  const shopId = sql(`insert into partner_shops (name, zone_id, address_line, phone, sells, is_pickup, commission_pct)
    values ('${shopName}', '40000000-0000-0000-0000-000000000001', 'Bole 77', '+251911000077', true, false, 10) returning id`);
  sql(`insert into partner_staff (profile_id, shop_id, is_owner) values ('${ownerId}', '${shopId}', true)`);
  const productId = sql(`insert into products (slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status, shop_id, review_status, approved_at)
    select 'tg-kettle-${RUN}', 'TGK-${RUN}', 'Kettle ${RUN}', 'Kettle', category_id, 650, 20, 'active', '${shopId}', 'approved', now() from products where sku = 'SMP-CH-001' returning id`);

  const app = spawn("npx", ["next", "start", "-p", String(PORT)], {
    env: { ...process.env, CUSTOMER_HOST: H.shop, STAFF_HOST: H.ocs, SUPER_ADMIN_HOST: H.ops, COURIER_HOST: H.courier, BUSINESS_HOST: H.business,
      TELEGRAM_SHOPS_BOT_TOKEN: TOKEN, TELEGRAM_API_BASE: `http://127.0.0.1:${MOCK_PORT}`, APP_URL: U("shop") },
    stdio: ["ignore", "pipe", "pipe"], detached: true,
  });
  if (process.env.E2E_SERVER_LOG) { const f = require("fs").createWriteStream(process.env.E2E_SERVER_LOG); app.stdout.pipe(f); app.stderr.pipe(f); }
  const b = await chromium.launch({ args: ["--host-resolver-rules=MAP *.fantaf.test 127.0.0.1"] });
  try {
    if (!(await waitFor(async () => (await fetch(`http://127.0.0.1:${PORT}/`).catch(() => null))?.ok ?? false, 40000))) throw new Error("app did not start");
    const biz = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await adminLogin(biz, U("business"), ownerEmail, "PartnerE2E2026x", "/business");
    await biz.goto(`${U("business")}/business/shop`);
    check((await biz.locator("[data-testid=shop-telegram]").innerText()).includes("Not connected"), "My shop: Telegram not connected yet");
    await biz.click("[data-testid=telegram-connect]");
    await biz.locator("[data-testid=telegram-links]").waitFor();
    const groupHref = await biz.locator("[data-testid=telegram-links] a").nth(1).getAttribute("href");
    const code = (groupHref ?? "").match(/startgroup=([0-9a-f]{64})$/)?.[1];
    check(!!code && groupHref.startsWith("https://t.me/abiye_shops_test_bot?startgroup="), "owner gets a one-time link to the shop bot (chat or group)");
    const hook = received.find((r) => r.method === "setWebhook");
    check(hook?.url === `${U("shop")}/api/telegram/shops` && hook?.secret_token === SECRET, "the bot webhook is set with its secret");

    const post = (secret, text, chatId = -100777) => fetch(`http://127.0.0.1:${PORT}/api/telegram/shops`, {
      method: "POST", headers: { "content-type": "application/json", ...(secret ? { "x-telegram-bot-api-secret-token": secret } : {}) },
      body: JSON.stringify({ update_id: 1, message: { message_id: 1, text, chat: { id: chatId, type: "supergroup", title: "Kettle team" } } }),
    });
    check((await post(null, `/start ${code}`)).status === 403 && (await post("wrong".padEnd(64, "x"), `/start ${code}`)).status === 403, "webhook refuses requests without the secret");
    check(sql(`select count(*) from audit_logs where action = 'shop_telegram_linked' and entity_id = '${shopId}'`) === "0", "nothing linked by a fake request");
    check((await post(SECRET, `/start@abiye_shops_test_bot ${code}`)).ok, "Telegram delivers /start <code> from the group");
    await waitFor(async () => received.some((r) => r.method === "sendMessage" && String(r.chat_id) === "-100777" && /connected to <b>TG Shop/.test(r.text)));
    check(received.some((r) => r.method === "sendMessage" && String(r.chat_id) === "-100777" && /connected to <b>TG Shop/.test(r.text)), "bot confirms in the group");
    await post(SECRET, `/start ${code}`, -100888);
    await waitFor(async () => received.some((r) => String(r.chat_id) === "-100888"));
    check(received.some((r) => String(r.chat_id) === "-100888" && /expired or was already used/.test(r.text)), "the link works once");
    await biz.reload();
    check((await biz.locator("[data-testid=telegram-linked]").innerText()).includes("Kettle team"), "My shop: connected to the group");
    await biz.click("button:has-text('Send a test message')");
    await toast(biz, "Test message sent");
    await waitFor(async () => received.some((r) => String(r.chat_id) === "-100777" && /Test message/.test(r.text)));
    check(received.some((r) => String(r.chat_id) === "-100777" && /Test message for <b>TG Shop/.test(r.text)), "owner's test message reaches the group");

    // a paid order with the shop's product → the group gets the products and prices
    const key = require("crypto").randomUUID();
    const hash = (s) => require("crypto").createHash("sha256").update(s).digest("hex");
    const custId = await ensureCustomer(`tgcust-${RUN}@example.com`, "CustomerE2E2026x");
    const payload = JSON.stringify({ idempotency_key: key, access_token_hash: hash(`tok-${key}`), tracking_code_hash: hash(`trk-${key}`), locale: "en",
      customer: { full_name: "TG Customer", phone: "+251911223344" },
      fulfillment: { method: "delivery", delivery_zone_id: "40000000-0000-0000-0000-000000000001", address_line: "Bole, House 5", instructions: "" },
      items: [{ type: "product", product_id: productId, quantity: 2 }] });
    const orderId = sql(`set role service_role; select public.create_order_for_user('${custId}', '${payload}'::jsonb) ->> 'order_id';`);
    const orderNo = sql(`select order_number from orders where id = '${orderId}'`);
    sql(`update order_shop_parts set status = 'preparing' where order_id = '${orderId}'; update orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = '${orderId}'`);
    await fetch(`http://127.0.0.1:${PORT}/api/cron/notifications`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
    await waitFor(async () => received.some((r) => String(r.chat_id) === "-100777" && r.text?.includes(orderNo)));
    const msg = received.find((r) => String(r.chat_id) === "-100777" && r.text?.includes(orderNo))?.text ?? "";
    check(msg.includes(`New paid order ${orderNo}`) && msg.includes(`2 × Kettle ${RUN} (TGK-${RUN})`) && msg.includes("650.00 ETB each = <b>1,300.00 ETB</b>")
      && msg.includes("Abiye fee (10%): −130.00 ETB") && msg.includes("You receive: 1,170.00 ETB"), "paid order: the group gets every product, price, fee and payout");
    check(!msg.includes("TG Customer") && !msg.includes("+251911223344") && !msg.includes("Bole, House 5"), "no customer details in the shop message");
    await biz.goto(`${U("business")}/business`);
    const part = await biz.locator("[data-testid=shop-part]", { hasText: orderNo }).innerText();
    check(part.includes("650.00 ETB each") && part.includes("1,300.00 ETB") && part.includes("1,170.00 ETB"), "Business app: the same products and prices");

    // disconnect
    await biz.goto(`${U("business")}/business/shop`);
    biz.on("dialog", (d) => d.accept());
    await biz.click("button:has-text('Disconnect')");
    await toast(biz, "Telegram disconnected");
    check(sql(`select count(*) from private.shop_telegram where shop_id = '${shopId}'`) === "0", "owner disconnects Telegram");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n").slice(0, 6).join(" / ")}`);
  } finally {
    await b.close();
    try { process.kill(-app.pid, "SIGTERM"); } catch {}
    mock.close();
    sql(`update profiles set is_active = false where id = '${ownerId}'; update partner_shops set is_active = false where id = '${shopId}'; update products set status = 'archived' where id = '${productId}'`);
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
