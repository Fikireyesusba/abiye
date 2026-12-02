/**
 * Telegram activity feed with MOCK Telegram + MOCK Resend: security events, high-risk alert,
 * admin actions, copies of customer notifications, switches. Own app on port 3105.
 *   npm run build && NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/telegram-feed.smoke.cjs
 */
const http = require("http");
const { spawn, execSync } = require("child_process");
const { chromium } = require("playwright");
const { adminLogin, edit } = require("./_admin.cjs");
const { ensureCustomer } = require("./_customer.cjs");

if (!/127\.0\.0\.1|localhost/.test(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "")) throw new Error("Local Supabase only");
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const PORT = 3105;
const B = `http://localhost:${PORT}`;
const TG_PORT = 4597;
const MAIL_PORT = 4596;
const TOKEN = "7000000001:AAFakeTokenForLocalTestsOnly_abcdefghijk";
const SEC_TOKEN = "7000000002:AAFakeSecurityTokenForLocalTestsOnly_abcd";
const STOCK_TOKEN = "7000000003:AAFakeStockTokenForLocalTestsOnly_abcdefg";
const REC_TOKEN = "7000000004:AAFakeReceiptsTokenForLocalTestsOnly_abcde";
const PRINT_TOKEN = "7000000005:AAFakePrintingTokenForLocalTestsOnly_abcd";
const KEY = "re_TestKeyForLocalOnly_1234567890";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const tg = [];
let rightsError = false; // simulate "member cannot send messages"
const secMsgs = [];
const orderMsgs = [];
const stockMsgs = [];
const recMsgs = [];
const printMsgs = [];
const printFiles = [];
const tgServer = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks).toString("utf8");
    const text = req.headers["content-type"]?.startsWith("application/json") ? JSON.parse(body).text : body.match(/name="caption"\r\n\r\n([\s\S]*?)\r\n--/)?.[1];
    const token = req.url.match(/^\/bot([^/]+)\//)?.[1];
    if (rightsError) {
      res.writeHead(400, { "content-type": "application/json" });
      return res.end(JSON.stringify({ ok: false, error_code: 400, description: "Bad Request: not enough rights to send text messages to the chat" }));
    }
    tg.push(text ?? "");
    ({ [SEC_TOKEN]: secMsgs, [STOCK_TOKEN]: stockMsgs, [REC_TOKEN]: recMsgs, [PRINT_TOKEN]: printMsgs }[token] ?? orderMsgs).push(text ?? "");
    if (token === PRINT_TOKEN) printFiles.push(body.match(/filename="([^"]+)"/)?.[1] ?? "");
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, result: { message_id: tg.length } }));
  });
});
const mailServer = http.createServer((req, res) => {
  req.on("data", () => {});
  req.on("end", () => { res.writeHead(200, { "content-type": "application/json" }); res.end('{"id":"x"}'); });
});
const has = (...parts) => tg.some((t) => parts.every((p) => t.includes(p)));
async function waitFor(fn, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await sleep(300); }
  return false;
}
const cron = () => fetch(`${B}/api/cron/notifications`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });

(async () => {
  // These tests cover the "payment waiting for approval" alerts (off by default since 0057): switch them on for the run.
  require("child_process").execSync(`psql -q "postgresql://postgres:postgres@127.0.0.1:54322/postgres"`, { input: `insert into website_settings (key, value, is_public) values ('telegram_feed', '{"pending_payments": true}', false) on conflict (key) do update set value = website_settings.value || excluded.value;` });
  await new Promise((r) => tgServer.listen(TG_PORT, "127.0.0.1", r));
  await new Promise((r) => mailServer.listen(MAIL_PORT, "127.0.0.1", r));
  sql("update notifications_outbox set status = 'dead', last_error = 'e2e reset' where status in ('pending','failed','processing'); delete from rate_limits; delete from website_settings where key = 'telegram_feed';");
  // Copies of customer messages are off by default; this test checks them, so switch them on (order progress stays at its default: off).
  sql(`insert into website_settings (key, value, is_public) values ('telegram_feed', '{"notifications": true, "pending_payments": true}', false)`);
  sql("update products set stock_quantity = 80 where sku = 'SMP-CH-001'");
  const app = spawn("npx", ["next", "start", "-p", String(PORT)], {
    env: { ...process.env, TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_ADMIN_CHAT_ID: "-100123", TELEGRAM_API_BASE: `http://127.0.0.1:${TG_PORT}`,
           TELEGRAM_SECURITY_BOT_TOKEN: SEC_TOKEN, TELEGRAM_SECURITY_CHAT_ID: "-100456",
           TELEGRAM_STOCK_BOT_TOKEN: STOCK_TOKEN, TELEGRAM_STOCK_CHAT_ID: "-100789", TELEGRAM_RECEIPTS_BOT_TOKEN: REC_TOKEN, TELEGRAM_RECEIPTS_CHAT_ID: "-100321",
           TELEGRAM_PRINTING_BOT_TOKEN: PRINT_TOKEN, TELEGRAM_PRINTING_CHAT_ID: "-100654",
           RESEND_API_KEY: KEY, EMAIL_FROM: "Abiye <orders@example.com>", EMAIL_API_BASE: `http://127.0.0.1:${MAIL_PORT}`, APP_URL: B },
    stdio: ["ignore", "pipe", "pipe"], detached: true,
  });
  const logs = [];
  app.stdout.on("data", (d) => logs.push(d.toString()));
  app.stderr.on("data", (d) => logs.push(d.toString()));
  const b = await chromium.launch();
  try {
    if (!(await waitFor(async () => (await fetch(B).catch(() => null))?.ok ?? false, 30000))) throw new Error("app did not start");
    const INTRUDER = `intruder-${RUN}@example.com`;

    // ---- security events: wrong admin password (from two networks → also a high-risk alert)
    for (const ip of ["198.51.100.7", "203.0.113.9"]) {
      const p = await (await b.newContext({ extraHTTPHeaders: { "x-forwarded-for": ip } })).newPage();
      await p.goto(`${B}/admin/login`);
      await p.fill("#email", INTRUDER);
      await p.fill("#password", "wrong-password-123");
      await p.click("button[type=submit]");
      await p.waitForSelector("[role=alert]");
    }
    check(await waitFor(() => has("SECURITY: NON-STAFF ACCOUNT TRIED THE ADMIN PANEL", INTRUDER) || has("SECURITY: WRONG PASSWORD", INTRUDER)),
      "failed admin sign-in reported to Telegram");
    check(has("Service: Admin sign-in", INTRUDER), "with service and event name");
    check(await waitFor(() => has("SECURITY ALERT: HIGH-RISK EMAIL", INTRUDER)), "🚨 high-risk alert");

    // ---- successful admin sign-in
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    o.on("dialog", (d) => d.accept());
    await adminLogin(o, B, OWNER.email, OWNER.password);
    check(await waitFor(() => has("SECURITY: SIGNED IN", OWNER.email)), "admin sign-in reported");

    // ---- admin action: block an email
    await o.goto(`${B}/admin/security?tab=blocked`);
    await o.fill("input[name=email]", INTRUDER);
    await o.fill("input[name=reason]", "Tried the admin panel");
    await o.click("form button:has-text('Block')");
    check(await waitFor(() => has("ADMIN ACTION: EMAIL BLOCKED", "Tried the admin panel")), "blocking reported with who and why");
    check(has("Service: Security · Type: Email blocked") && has("Suggested action"), "admin action: service, type and suggested action");

    // ---- copy of a customer notification
    const cid = await ensureCustomer(`feed-${RUN}@example.com`, "FeedE2E2026x");
    const key = sql("select gen_random_uuid()");
    sql(`set role service_role; select public.create_order_for_user('${cid}', jsonb_build_object('idempotency_key','${key}',
      'access_token_hash',encode(sha256('a${key}'::bytea),'hex'),'tracking_code_hash',encode(sha256('b${key}'::bytea),'hex'),
      'customer',jsonb_build_object('full_name','Feed Buyer','phone','+251911223393'),'fulfillment',jsonb_build_object('method','pickup'),
      'items',jsonb_build_array(jsonb_build_object('type','product','product_id','20000000-0000-0000-0000-000000000007','quantity',1))))`);
    const num = sql(`select order_number from orders where idempotency_key = '${key}'`);
    await cron();
    await cron();
    await sleep(1500);
    check(!has("SENT: ORDER PLACED (HOW TO PAY)", num), "no copies of customer emails in Telegram (payments only)");

    // ---- the two groups
    check(secMsgs.some((t) => t.includes(INTRUDER)) && !orderMsgs.some((t) => t.includes(INTRUDER)), "security messages go only to the security group");
    check(!secMsgs.some((t) => t.includes(num)), "order messages never go to the security group");
    check(secMsgs.some((t) => t.includes("ADMIN ACTION: EMAIL BLOCKED")), "admin actions go to the security group");
    await sleep(1500);
    check(!orderMsgs.some((t) => t.includes("ORDER PLACED — AWAITING PAYMENT") && t.includes(num)), "by default: no 'order placed' message (approvals only)");
    // receipt uploaded → orders group (needs approval); decision → receipts group gets the receipt record
    sql(`set role service_role; select public.submit_payment(jsonb_build_object('order_id',(select id from orders where order_number = '${num}'),
      'access_token_hash',encode(sha256('a${key}'::bytea),'hex'),'transaction_reference','FTFEED${RUN}',
      'receipt',jsonb_build_object('path','orders/feed/${RUN}.png','mime','image/png','size',100,'sha256',encode(sha256('feed${RUN}'::bytea),'hex'))))`);
    await cron();
    check(await waitFor(() => orderMsgs.some((t) => t.includes(num) && t.includes("Receipt uploaded — verify payment"))), "receipt uploaded → orders group (approval needed)");
    sql(`begin; select set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users where email = '${OWNER.email}'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
         set local role authenticated; select public.admin_review_payment((select id from payment_submissions where transaction_reference = 'FTFEED${RUN}'), 'verified'); commit;`);
    await cron();
    check(await waitFor(() => recMsgs.some((t) => t.includes("PAYMENT VERIFIED") && t.includes(num) && t.includes(`FTFEED${RUN}`))), "verified receipt → receipts group");
    check(await waitFor(() => orderMsgs.some((t) => t.includes("PAYMENT VERIFIED") && t.includes(num))), "completed (verified) payment → orders group");
    // stock alert → stock group
    sql("update products set stock_quantity = 80, low_stock_threshold = 5 where sku = 'SMP-CH-001'; update products set stock_quantity = 3 where sku = 'SMP-CH-001'; update products set stock_quantity = 80 where sku = 'SMP-CH-001'");
    await cron();
    check(await waitFor(() => stockMsgs.some((t) => t.includes("LOW STOCK"))) && !orderMsgs.some((t) => t.includes("LOW STOCK")), "stock alert → stock group (not the orders group)");
    // order steps are never sent (even if the old switch is on)
    sql(`update website_settings set value = value || '{"order_progress": true}' where key = 'telegram_feed'`);
    sql(`begin; select set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users where email = '${OWNER.email}'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
         set local role authenticated; select public.admin_start_preparing((select id from orders where order_number = '${num}'), auth.uid());
         select public.admin_mark_ready((select id from orders where order_number = '${num}')); commit;`);
    await cron();
    await sleep(1500);
    check(!orderMsgs.some((t) => t.includes("ORDER READY FOR PICKUP") && t.includes(num)), "order steps are not sent");
    await o.goto(`${B}/admin/notifications?tab=telegram`);
    await o.locator("button:has-text('Send test message')").nth(1).click();
    check(await waitFor(() => secMsgs.some((t) => t.includes("Test message — security group"))), "security group test message");
    await o.goto(`${B}/admin/notifications?tab=messages`);
    check(await o.locator("nav[aria-label=Sub-sections] a:has-text('Security & admin')").count() === 1 && await o.locator("nav[aria-label=Sub-sections] a:has-text('Payments & wallet')").count() === 1, "notifications grouped by category");
    await o.goto(`${B}/admin/notifications?tab=telegram`);

    // ---- printing group: documents as soon as the payment is submitted (not before)
    const jobId = sql("select gen_random_uuid()");
    sql(`insert into printing_jobs (id, user_id, access_token_hash, customer_name, customer_phone, color_mode, paper_size, sides, copies, page_count, total_etb, status)
         values ('${jobId}', '${cid}', encode(sha256('pj${RUN}'::bytea),'hex'), 'Print Buyer', '+251911223393', 'color', 'A4', 'double', 2, 4, 80, 'awaiting_payment');
         insert into printing_files (job_id, storage_path, original_name, mime_type, size_bytes, sha256, page_count)
         values ('${jobId}', 'e2e/${RUN}/thesis.pdf', 'My thesis.pdf', 'application/pdf', 20, encode(sha256('doc${RUN}'::bytea),'hex'), 4);`);
    const up = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/printing-files/e2e/${RUN}/thesis.pdf`, {
      method: "POST", headers: { apikey: process.env.SUPABASE_SECRET_KEY, authorization: `Bearer ${process.env.SUPABASE_SECRET_KEY}`, "content-type": "application/pdf" },
      body: Buffer.from("%PDF-1.4 test document"),
    });
    check(up.ok, "test document stored");
    await cron();
    await sleep(1000);
    check(printMsgs.length === 0, "nothing sent to the printing group before the payment");
    sql(`update printing_jobs set status = 'payment_verification' where id = '${jobId}'`);
    await cron();
    await sleep(1000);
    check(printMsgs.length === 0, "payment submitted: no document yet (only once approved)");
    sql(`update printing_jobs set status = 'printing' where id = '${jobId}'`);
    await cron();
    check(await waitFor(() => printMsgs.some((t) => t.includes("PRINT — PAID") && t.includes("My thesis.pdf") && t.includes("double-sided"))), "payment approved: document sent to the printing group with the print options");
    check(printFiles.includes("My thesis.pdf"), "as a file with the customer's file name");
    check(!orderMsgs.some((t) => t.includes("PRINT —")) && !recMsgs.some((t) => t.includes("PRINT —")), "only in the printing group");

    // ---- every Excel export: a copy (the file) in the receipts group
    const tday = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw" }).format(new Date());
    const exp = await o.request.get(`${B}/admin/orders/export?from=${tday}&to=${tday}&status=all`);
    check(exp.ok(), "orders exported");
    check(await waitFor(() => recMsgs.some((t) => t.includes("EXCEL EXPORT") && t.includes(`orders-${tday}_to_${tday}.xlsx`))), "the Excel file was also sent to the receipts group");
    const xrow = `select status || ':' || (select count(*) from storage.objects s where s.bucket_id = 'excel-exports' and s.name = o.attachment_path)
      from notifications_outbox o where event_type = 'excel_export' and payload ->> 'file_name' = 'orders-${tday}_to_${tday}.xlsx' order by id desc limit 1`;
    check(await waitFor(() => sql(xrow) === "sent:0"),
      "sent through the queue (retried if Telegram fails); the stored copy is removed once sent");
    const promoExp = await o.request.get(`${B}/admin/exports/download?kind=promotions&from=${tday}&to=${tday}`);
    check(promoExp.ok() && await waitFor(() => recMsgs.some((t) => t.includes("EXCEL EXPORT") && t.includes("Promotion uses") && t.includes(`promotions-${tday}_to_${tday}.xlsx`))),
      "the promotion-uses Excel is sent to the receipts group too");

    // ---- promotions: every change is a security alert
    await o.goto(`${B}/admin/promotions?tab=new`);
    await o.fill("#pt-en-new", `Feed promo ${RUN}`);
    await o.fill("#pc-new", `FEED${RUN}`);
    await o.fill("#pdv-new", "15");
    await o.click("button:has-text('Create promotion')");
    await o.waitForSelector("[data-sonner-toast]:has-text('Promotion created')");
    check(await waitFor(() => secMsgs.some((t) => t.includes("PROMOTION: CREATED") && t.includes(`FEED${RUN}`.toUpperCase()) && t.includes("15% off") && /Action by User ID: \d{6}/.test(t))),
      "creating a promotion: security alert with the code, discount and who did it");
    check(!orderMsgs.some((t) => t.includes(`FEED${RUN}`.toUpperCase())) && !recMsgs.some((t) => t.includes(`FEED${RUN}`.toUpperCase())), "promotion alerts only in the security group");
    await o.goto(`${B}/admin/notifications?tab=telegram`);

    // ---- bot without rights → hint + Retry all failed
    rightsError = true;
    await o.locator("button:has-text('Send test message')").first().click();
    await o.waitForSelector("[data-sonner-toast]:has-text('could not be delivered')");
    await o.goto(`${B}/admin/notifications?tab=messages`);
    check((await o.locator("main").innerText()).includes("cannot post in the group"), "explains the missing bot rights");
    rightsError = false;
    const beforeRetry = orderMsgs.length;
    await o.click("button:has-text('Retry all failed')");
    await o.waitForSelector("[data-sonner-toast]:has-text('retried')");
    check(await waitFor(() => orderMsgs.slice(beforeRetry).some((t) => t.includes("Test message — orders & payments group"))), "Retry all failed delivers once the bot can post");

    // ---- switches: security off → no more security messages
    await o.goto(`${B}/admin/notifications?tab=telegram`);
    await edit(o, "input[name=security]");
    await o.uncheck("input[name=security]");
    await o.click("form:has(input[name=security]) button[type=submit]");
    await o.waitForSelector("[data-sonner-toast]:has-text('Telegram activity feed saved')");
    const before = tg.length;
    const q = await (await b.newContext({ extraHTTPHeaders: { "x-forwarded-for": "192.0.2.55" } })).newPage();
    await q.goto(`${B}/admin/login`);
    await q.fill("#email", `quiet-${RUN}@example.com`);
    await q.fill("#password", "wrong-password-123");
    await q.click("button[type=submit]");
    await q.waitForSelector("[role=alert]");
    await sleep(2500);
    check(!tg.slice(before).some((t) => t.includes(`quiet-${RUN}@example.com`)), "no security messages when switched off");
    check(tg.every((t) => /Service: .+ · Type: .+/.test(t)), `every message has service + type (${tg.length} messages)`);
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
    console.log(logs.join("").slice(-1500));
  } finally {
    await b.close();
    sql(`delete from website_settings where key = 'telegram_feed'; delete from blocked_emails where email like 'intruder-%@example.com';`);
    try { process.kill(-app.pid, "SIGTERM"); } catch {}
    tgServer.close();
    mailServer.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
