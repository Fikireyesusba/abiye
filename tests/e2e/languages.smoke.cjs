/**
 * Amharic version switched on / off by the admin (Admin → Manage services → Amharic version) for the customer
 * website, the courier app and the Business app. Off: English only and no switch, even with an Amharic choice saved.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/languages.smoke.cjs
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
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });

(async () => {
  sql("delete from rate_limits where true; delete from website_settings where key = 'languages'; delete from app_terms where true");
  const custEmail = `lang-${RUN}@example.com`;
  await ensureCustomer(custEmail, "LangE2E2026xx");
  const courierEmail = `lcourier-${RUN}@example.com`;
  const courier = await ensureCustomer(courierEmail, "LangE2E2026xx");
  sql(`insert into profiles (id, full_name, role_id) select '${courier}', 'Courier ${RUN}', id from admin_roles where key = 'courier'`);
  const origAm = sql("select name_am from products where sku = 'SMP-CH-001'");
  const b = await chromium.launch();
  const openMenu = async (p) => { await p.click("button[aria-controls=account-menu]"); await p.waitForSelector("#account-menu"); };
  try {
    // ---- off (default): customers and couriers see no switch
    const c = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await loginCustomer(c, B, custEmail, "LangE2E2026xx", "/");
    await openMenu(c);
    check(await c.locator("[data-testid=site-lang]").count() === 0, "Amharic off: no language choice in the customer menu");
    await c.goto(`${B}/account/profile`);
    check(await c.locator("[data-testid=site-lang]").count() === 0, "Amharic off: no language choice on the Profile page");
    const k = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await adminLogin(k, B, courierEmail, "LangE2E2026xx", "/courier");
    await k.goto(`${B}/courier`);
    check(await k.locator("[data-testid=app-lang]").count() === 0, "Amharic off: no EN / አማ switch in the courier app");

    // ---- admin turns Amharic on for customers only
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    await adminLogin(o, B, OWNER.email, OWNER.password);
    await o.goto(`${B}/admin/services`);
    const box = o.locator("[data-testid=amharic-switches]");
    check(await box.locator("input[type=checkbox]").count() === 3, "Manage services: Amharic switches for customers, courier app and Business app");
    await box.locator("[data-testid=edit-unlock]").click();
    await box.locator("#lang-customer").check();
    await box.locator("button:has-text('Save')").click();
    await toast(o, "Amharic switches saved");
    check(sql("select value->>'customer' || ',' || (value->>'courier') from website_settings where key = 'languages'") === "true,false", "saved: customers on, courier app off");

    // ---- customer switches to Amharic
    await c.goto(`${B}/`);
    await openMenu(c);
    await c.click("[data-testid=site-lang-am]");
    await c.waitForSelector("[data-testid=site-lang][data-lang=am]");
    check((await c.locator("html").getAttribute("lang")) === "am" || (await c.locator("#account-menu").innerText()).includes("ትዕዛዞቼ"), "customer menu in Amharic");
    await c.goto(`${B}/account/profile`);
    check((await c.locator("h1").innerText()) === "መገለጫ" && await c.locator("[data-testid=site-lang][data-lang=am]").count() === 1, "Profile page in Amharic, with the language choice");
    await c.goto(`${B}/cart`);
    check((await c.locator("[data-testid=cart-button]").innerText()).includes("ቅርጫት"), "the choice stays on other pages (header in Amharic)");
    await k.reload();
    check(await k.locator("[data-testid=app-lang]").count() === 0, "courier app still has no switch (only customers were turned on)");

    // ---- Amharic product name typed by staff shows in Amharic mode; an empty box shows the English name
    const prod = sql("select id || '|' || slug || '|' || name_en from products where sku = 'SMP-CH-001'").split("|");
    const amName = `ቅባት ${RUN}`;
    await o.goto(`${B}/admin/products/${prod[0]}/edit`);
    await o.locator("[data-testid=edit-unlock]").first().click();
    await o.fill("#name_am", amName);
    await o.click("button:has-text('Save changes')");
    await o.waitForSelector("[data-sonner-toast]", { timeout: 20000 });
    check(sql(`select name_am from products where id = '${prod[0]}'`) === amName, "admin: Amharic product name saved");
    await c.goto(`${B}/products/${prod[1]}`);
    check((await c.locator("h1").innerText()).includes(amName), "customer in Amharic sees the Amharic product name");
    await o.reload();
    check((await o.locator("#name_am").inputValue()) === amName, "edit form shows the saved Amharic name");
    await o.locator("[data-testid=edit-unlock]").first().click();
    await o.fill("#name_am", "");
    await o.click("button:has-text('Save changes')");
    await o.waitForSelector("[data-sonner-toast]", { timeout: 20000 });
    await c.reload();
    check((await c.locator("h1").innerText()).includes(prod[2]), "Amharic box left empty: the English name is shown");
    await o.reload();
    check((await o.locator("#name_am").inputValue()) === "", "edit form: Amharic box empty again (not filled with the English copy)");

    // ---- courier app on
    await o.goto(`${B}/admin/services`);
    await box.locator("[data-testid=edit-unlock]").click();
    await box.locator("#lang-courier").check();
    await box.locator("button:has-text('Save')").click();
    await toast(o, "Amharic switches saved");
    await k.reload();
    await k.click("[data-testid=app-lang-am]");
    await k.waitForSelector("[data-testid=app-lang][data-lang=am]");
    check((await k.locator("nav[aria-label=Courier]").innerText()).includes("ሥራዎች"), "courier app switched on by the admin: the courier can use Amharic");

    // ---- admin turns everything off: back to English, no switch, even with Amharic chosen on the phone
    await o.goto(`${B}/admin/services`);
    await box.locator("[data-testid=edit-unlock]").click();
    await box.locator("#lang-customer").uncheck();
    await box.locator("#lang-courier").uncheck();
    await box.locator("button:has-text('Save')").click();
    await toast(o, "Amharic switches saved");
    await c.goto(`${B}/account/profile`);
    check((await c.locator("h1").innerText()) === "Profile" && await c.locator("[data-testid=site-lang]").count() === 0, "customers: Amharic off → English again, no choice");
    await k.reload();
    check((await k.locator("nav[aria-label=Courier]").innerText()).includes("Jobs") && await k.locator("[data-testid=app-lang]").count() === 0, "courier: Amharic off → English again, no switch");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n").slice(0, 6).join(" / ")}`);
  } finally {
    await b.close();
    sql(`update products set name_am = $am$${origAm}$am$ where sku = 'SMP-CH-001'`);
    sql(`delete from website_settings where key = 'languages'; update profiles set is_active = false where id = '${courier}'`);
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
