/**
 * Manage services: pausing a service shows "temporarily unavailable" and the database refuses it.
 * Also: a single failed sign-in is an active (red) security alert; blocked emails are refused quietly.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/services.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin, edit } = require("./_admin.cjs");
const { ensureCustomer, loginCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";

(async () => {
  sql("delete from rate_limits; update website_settings set value = value || '{\"shop\": true, \"printing\": true, \"wallet\": true, \"reviews\": true, \"signup\": true}' where key = 'services'");
  const b = await chromium.launch();
  try {
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    o.on("dialog", (d) => d.accept());
    await adminLogin(o, B, OWNER.email, OWNER.password);
    await o.goto(`${B}/admin/services`);
    check(await o.locator("aside a[href='/admin/services']").count() === 1 && await o.locator("[data-service]").count() === 5, "Manage services section with 5 services");
    await edit(o, "#svc-printing");
    await o.uncheck("#svc-printing");
    await o.uncheck("#svc-shop");
    await o.fill("#note_en", `Back on Monday ${RUN}`);
    await o.click("button:has-text('Save')");
    await o.waitForSelector("[data-sonner-toast]:has-text('Settings saved')");
    check(sql("select (value->>'printing') || (value->>'shop') from website_settings where key = 'services'") === "falsefalse", "printing and shop paused");

    const email = `svc-${RUN}@example.com`;
    await ensureCustomer(email, "ServiceE2E2026x");
    const c = await (await b.newContext()).newPage();
    await loginCustomer(c, B, email, "ServiceE2E2026x");
    await c.goto(`${B}/printing`);
    check(await c.locator("[data-service-off=printing]").count() === 1 && (await c.locator("main").innerText()).includes(`Back on Monday ${RUN}`), "printing page: temporarily unavailable, with the message");
    check(await c.locator("#print-files").count() === 0, "no upload form while printing is paused");
    await c.goto(`${B}/`);
    check(await c.locator("a[href='/printing']").count() === 0, "printing paused: no printing link anywhere on the home page (menu, department tiles, hero, call-out)");
    await c.goto(`${B}/about`);
    check(await c.locator("main li h2:text-is('Printing')").count() === 0, "printing paused: not listed on About us");
    await c.goto(`${B}/help`);
    check(await c.locator("#printing").count() === 0 && await c.locator("a[href='#printing']").count() === 0, "printing paused: no printing help section");
    const man = await (await c.request.get(`${B}/manifest.webmanifest`)).json();
    check(!(man.shortcuts ?? []).some((x) => x.url === "/printing"), "printing paused: no Printing app shortcut");
    // shop paused too: departments, products, search, Shop now — and the basket (nothing can go in it)
    await c.goto(`${B}/`);
    check(await c.locator("a[href='/shop'], a[href='/cosmetics'], a[href='/electronics']").count() === 0 && await c.locator("input[name=q]").count() === 0
      && await c.locator("main article").count() === 0, "shop paused: no departments, product lists, Shop now or search on the home page");
    check(await c.locator("a[href='/cart']").count() === 0, "shop and printing paused: no basket button");
    check(!(man.shortcuts ?? []).some((x) => x.url === "/shop"), "shop paused: no Shop app shortcut");
    await c.goto(`${B}/help`);
    check(await c.locator("#shopping").count() === 0, "shop paused: no shopping help section");
    await c.goto(`${B}/shop`);
    check(await c.locator("[data-service-off=shop]").count() === 1 && await c.locator("article button:has-text('Add to cart')").count() === 0, "shop: notice and no Add to cart buttons");
    await c.goto(`${B}/products/sample-usb-c-fast-charger`);
    check(await c.locator("main button:has-text('Add to cart')").count() === 0 && await c.locator("[data-service-off=shop]").count() === 1, "product page: no Add to cart");
    let refused = false;
    try {
      sql(`set role service_role; select public.create_order_for_user('${sql(`select id from auth.users where email = '${email}'`)}', jsonb_build_object('idempotency_key', gen_random_uuid(),
        'access_token_hash', encode(sha256('x${RUN}'::bytea),'hex'), 'tracking_code_hash', encode(sha256('y${RUN}'::bytea),'hex'),
        'customer', jsonb_build_object('full_name', 'Svc Buyer', 'phone', '+251911223399'), 'fulfillment', jsonb_build_object('method', 'pickup'),
        'items', jsonb_build_array(jsonb_build_object('type', 'product', 'product_id', '20000000-0000-0000-0000-000000000007', 'quantity', 1))))`);
    } catch (e) { refused = /service_unavailable/.test(String(e.stderr ?? e.message)); }
    check(refused, "the database refuses a product order while the shop is paused");

    // back on
    await o.goto(`${B}/admin/services`);
    await edit(o, "#svc-printing");
    await o.check("#svc-printing");
    await o.check("#svc-shop");
    await o.fill("#note_en", "");
    await o.click("button:has-text('Save')");
    await o.waitForSelector("[data-sonner-toast]:has-text('Settings saved')");
    await c.goto(`${B}/printing`);
    check(await c.locator("[data-service-off]").count() === 0 && await c.locator("#print-files").count() === 1, "back on: printing form is back");
    await c.goto(`${B}/`);
    check(await c.locator("a[href='/printing']").count() >= 3, "back on: printing links are back on the home page");
    check(await c.locator("a[href='/shop']").count() >= 1 && await c.locator("a[href='/cart']").count() === 1 && await c.locator("input[name=q]").count() >= 1
      && await c.locator("main article").count() > 0, "back on: Shop now, search, basket and products are back");
    check((await c.locator("[data-testid=cart-button]").innerText()).trim().startsWith("Cart"), "basket button shows the word Cart next to the icon");

    // home layout: signed-in customers start at the categories, Home is first in the side menu
    check(await c.locator("[data-testid=home-hero]").count() === 0 && await c.locator("main a[href='/shop']").count() >= 1, "signed in: home opens on the categories, no welcome banner");
    check(await c.locator("[data-testid=home-why]").count() === 0, "signed in: no Why shop with us");
    check(await c.locator("[data-testid=home-visit]").count() === 0, "signed in: no Visit or contact us");
    check(await c.locator("header nav[aria-label=Main] a:text-is('Home')").count() === 0, "no Home button in the top bar");
    await c.click("button[aria-controls=account-menu]");
    check(await c.locator("[role=dialog] nav a").first().getAttribute("href") === "/", "side menu: Home is the first row");
    await c.locator("[role=dialog] button[aria-label]").last().click().catch(() => {});
    await c.keyboard.press("Escape").catch(() => {});

    // printing paused only: shopping still works, no printing notice for a products-only basket
    sql("update website_settings set value = value || '{\"printing\": false}' where key = 'services'");
    await c.goto(`${B}/products/sample-usb-c-fast-charger`);
    await c.click("main button:has-text('Add to cart')");
    await c.waitForTimeout(800);
    await c.goto(`${B}/cart`);
    await c.waitForSelector("a[href='/checkout']");
    check(await c.locator("[data-service-off]").count() === 0, "printing paused: basket with products shows no printing notice");
    await c.goto(`${B}/checkout`);
    await c.waitForSelector("main form button[type=submit]");
    check(await c.locator("[data-service-off]").count() === 0 && await c.locator("form button[type=submit]").count() >= 1, "printing paused: checkout for products works, no printing notice");
    sql("update website_settings set value = value || '{\"printing\": true}' where key = 'services'");

    // sign-ups paused
    sql("update website_settings set value = value || '{\"signup\": false}' where key = 'services'");
    const v = await (await b.newContext()).newPage();
    await v.goto(`${B}/`);
    check(await v.locator("a[href='/account/signup']").count() === 0, "home: no Create account while sign-ups are paused");
    await v.goto(`${B}/account/login`);
    check(await v.locator("main a[href^='/account/signup']").count() === 0, "sign-in page: no Create account link while sign-ups are paused");
    await v.click("button[aria-controls=account-menu]");
    check(await v.locator("#account-menu a[href='/account/signup'], [role=dialog] a[href='/account/signup']").count() === 0, "side menu: no Create account while sign-ups are paused");
    await v.goto(`${B}/help`);
    check(await v.locator("#account a[href='/account/signup']").count() === 0, "help: no Create account link while sign-ups are paused");

    // wallet and reviews paused: gone from the menu, account page, product pages, orders and help
    sql("update website_settings set value = value || '{\"wallet\": false, \"reviews\": false}' where key = 'services'");
    sql(`update customer_accounts set wallet_balance_etb = 0 where id = (select id from auth.users where email = '${email}')`);
    await c.goto(`${B}/account`);
    check(await c.locator("main a[href='/account/wallet']").count() === 0, "wallet paused: no balance card on My account (balance 0)");
    await c.click("button[aria-controls=account-menu]");
    check(await c.locator("[role=dialog] a[href='/account/wallet']").count() === 0, "wallet paused: no My balance in the side menu");
    await c.goto(`${B}/products/sample-usb-c-fast-charger`);
    check(await c.locator("#reviews").count() === 0 && await c.locator("a[href='#reviews']").count() === 0, "reviews paused: no stars, reviews or review box on the product page");
    await c.goto(`${B}/help`);
    check(await c.locator("#wallet").count() === 0 && !(await c.locator("#shopping").innerText()).includes("Reviews:"), "help: no wallet section and no reviews line");
    sql("update website_settings set value = value || '{\"wallet\": true, \"reviews\": true}' where key = 'services'");
    await c.goto(`${B}/account`);
    check(await c.locator("main a[href='/account/wallet']").count() === 1, "wallet back on: balance card is back");
    await c.goto(`${B}/products/sample-usb-c-fast-charger`);
    check(await c.locator("#reviews").count() === 1, "reviews back on: reviews section is back");
    await v.goto(`${B}/account/signup`);
    check(await v.locator("[data-service-off=signup]").count() === 1 && await v.locator("#password").count() === 0, "sign-up page: temporarily unavailable");
    sql("update website_settings set value = value || '{\"signup\": true}' where key = 'services'");
    await v.goto(`${B}/`);
    check(await v.locator("a[href='/account/signup']").count() >= 1, "home: Create account for signed-out visitors");
    check(await v.locator("[data-testid=home-hero]").count() === 1, "signed out: home still shows the welcome banner");
    check(await v.locator("[data-testid=home-visit]").count() === 1, "signed out: Visit or contact us shown");
    check(await v.locator("[data-testid=home-why]").count() === 1 && await v.evaluate(() => {
      const why = document.querySelector("[data-testid=home-why]"), cats = document.getElementById("home-categories");
      return !cats || !!(why.compareDocumentPosition(cats) & Node.DOCUMENT_POSITION_FOLLOWING);
    }), "signed out: Why shop with us right under the welcome banner, before the categories");

    // ---- security: one failed sign-in is an active alert; blocked emails refused without an alert
    const typo = `typo-${RUN}@example.com`;
    const q = await (await b.newContext()).newPage();
    await q.goto(`${B}/account/login`);
    await q.fill("#email", typo);
    await q.fill("#password", "wrong-password-1");
    await q.click("form button[type=submit]");
    await q.waitForSelector("form [role=alert]");
    await o.goto(`${B}/admin/security?tab=emails`);
    check(await o.locator(`tr:has-text("${typo}") :text("active alert")`).count() === 1, "one failed sign-in: marked as an active alert (red)");
    check(await o.locator("nav[aria-label=Sections] a:has-text('Suspicious emails') span[aria-label*='active alert']").count() === 1, "red count on the Suspicious emails tab");
    sql(`insert into blocked_emails (email, reason) values ('blocked-${RUN}@example.com', 'test')`);
    const before = Number(sql("select count(*) from security_events"));
    await q.goto(`${B}/account/login`);
    await q.fill("#email", `blocked-${RUN}@example.com`);
    await q.fill("#password", "whatever-123");
    await q.click("form button[type=submit]");
    await q.waitForSelector("form [role=alert]");
    check((await q.locator("form [role=alert]").innerText()).includes("not allowed"), "blocked email: “You're not allowed”");
    check(Number(sql("select count(*) from security_events")) === before, "blocked email: no event, no alert");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    sql("update website_settings set value = value || '{\"shop\": true, \"printing\": true, \"wallet\": true, \"reviews\": true, \"signup\": true, \"note\": {\"en\": \"\", \"am\": \"\"}}' where key = 'services'");
    await b.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
