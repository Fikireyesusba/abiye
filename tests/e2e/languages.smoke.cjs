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
const openAppMenu = async (page) => { await page.click("[data-testid=app-menu-open]"); await page.waitForSelector("[data-testid=app-menu]"); };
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
  const origAbout = sql("select coalesce((select value::text from website_settings where key = 'about'), '')");
  const b = await chromium.launch();
  const openMenu = async (p) => { await p.click("button[aria-controls=account-menu]"); await p.waitForSelector("#account-menu"); };
  try {
    // ---- off (default): customers and couriers see no switch
    const c = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await loginCustomer(c, B, custEmail, "LangE2E2026xx", "/");
    await openMenu(c);
    check(await c.locator("[data-testid=site-lang]").count() === 0, "Amharic off: no language choice in the customer menu");
    await c.goto(`${B}/account/settings`);
    check(await c.locator("[data-testid=site-lang]").count() === 0, "Amharic off: no language choice on the Settings page");
    const k = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await adminLogin(k, B, courierEmail, "LangE2E2026xx", "/courier");
    await k.goto(`${B}/courier`);
    await openAppMenu(k);
    check(await k.locator("[data-testid=app-lang]").count() === 0, "Amharic off: no EN / አማ switch in the courier app");
    await k.keyboard.press("Escape");

    // ---- admin turns Amharic on: one switch for all apps
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    await adminLogin(o, B, OWNER.email, OWNER.password);
    await o.goto(`${B}/admin/services`);
    const box = o.locator("[data-testid=amharic-switches]");
    check(await box.locator("input[type=checkbox]").count() === 1, "Manage services: one Amharic switch for all apps");
    await box.locator("[data-testid=edit-unlock]").click();
    await box.locator("#lang-all").check();
    await box.locator("button:has-text('Save')").click();
    await toast(o, "Amharic version saved");
    check(sql("select concat_ws(',', value->>'customer', value->>'courier', value->>'shop') from website_settings where key = 'languages'") === "true,true,true", "saved: Amharic on for customers, courier app and Business app");
    await o.reload();
    check((await box.locator("[data-testid=amharic-state]").innerText()).includes("Amharic on"), "admin sees Amharic on");

    // ---- customer switches to Amharic
    await c.goto(`${B}/`);
    await openMenu(c);
    await c.click("[data-testid=site-lang-am]");
    await c.waitForSelector("[data-testid=site-lang][data-lang=am]");
    check((await c.locator("html").getAttribute("lang")) === "am" || (await c.locator("#account-menu").innerText()).includes("ትዕዛዞቼ"), "customer menu in Amharic");
    await c.goto(`${B}/account/settings`);
    check((await c.locator("h1").innerText()) === "ቅንብሮች", "Settings page in Amharic (the language choice stays in the side menu)");
    await c.goto(`${B}/cart`);
    check((await c.locator("[data-testid=cart-button]").innerText()).includes("ቅርጫት"), "the choice stays on other pages (header in Amharic)");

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

    // ---- website texts: Amharic About page title typed in Settings shows in Amharic mode
    await o.goto(`${B}/admin/settings?tab=about`);
    const about = o.locator("form:has([data-testid=about-body])");
    await about.locator("[data-testid=edit-unlock]").click();
    await about.locator("input[name=title_en]").fill(`About ${RUN}`);
    await about.locator("input[name=title_am]").fill(`ስለ እኛ ${RUN}`);
    await about.locator("button[type=submit]").click();
    await toast(o, "Settings saved");
    await c.goto(`${B}/about`);
    check((await c.locator("h1").innerText()).includes(`ስለ እኛ ${RUN}`), "website text: Amharic About title shown in Amharic mode");
    await o.goto(`${B}/admin/settings?tab=legal`);
    check(await o.locator("[data-testid=terms-am]").count() === 1 && await o.locator("[data-testid=privacy-am]").count() === 1, "Settings: Amharic boxes for terms and privacy");
    await o.goto(`${B}/admin/settings?tab=homepage`);
    check(await o.locator("input[name=hero_title_am]").count() === 1, "Settings: Amharic box for the home page headline");
    {
      // Hero background video: a non-video is refused and deleted; a real MP4 header is linked and plays on the home page
      const vid = o.locator("[data-testid=hero-video-setting] input[type=file]");
      await vid.setInputFiles({ name: "fake.mp4", mimeType: "video/mp4", buffer: Buffer.from("this is not a video at all, really not") });
      await toast(o, "not an MP4 or WebM");
      const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom"), Buffer.alloc(2000)]);
      await vid.setInputFiles({ name: "hero.mp4", mimeType: "video/mp4", buffer: mp4 });
      await toast(o, "Homepage video updated");
      check(sql("select value->>'hero_video_path' like 'branding/%.mp4' from website_settings where key = 'homepage'") === "t", "Settings: hero video uploaded, checked and linked");
      const v = await o.context().browser().newPage();
      await v.goto(`${B}/`);
      check(await v.locator("[data-testid=home-hero-video][autoplay][muted][loop]").count() === 1, "home page: the hero plays the video silently on a loop");
      await v.close();
      await o.reload();
      await o.locator("[data-testid=hero-video-setting] button:has-text('Remove video')").click();
      await toast(o, "removed");
      check(sql("select value->>'hero_video_path' is null from website_settings where key = 'homepage'") === "t", "Settings: hero video removed");
    }

    // ---- the same switch turned the courier app on
    await k.reload();
    await openAppMenu(k);
    await k.click("[data-testid=app-lang-am]");
    await k.waitForSelector("[data-testid=app-lang][data-lang=am]");
    check((await k.locator("[data-testid=app-menu] nav").innerText()).includes("መነሻ"), "the same switch turned the courier app on: the courier can use Amharic");

    // ---- admin turns everything off: back to English, no switch, even with Amharic chosen on the phone
    await o.goto(`${B}/admin/services`);
    await box.locator("[data-testid=edit-unlock]").click();
    await box.locator("#lang-all").uncheck();
    await box.locator("button:has-text('Save')").click();
    await toast(o, "Amharic version saved");
    check(sql("select concat_ws(',', value->>'customer', value->>'courier', value->>'shop') from website_settings where key = 'languages'") === "false,false,false", "saved: Amharic off everywhere");
    await c.goto(`${B}/account/settings`);
    await openMenu(c);
    check((await c.locator("h1").innerText()) === "Settings" && await c.locator("[data-testid=site-lang]").count() === 0, "customers: Amharic off → English again, no choice");
    await k.reload();
    await openAppMenu(k);
    check((await k.locator("[data-testid=app-menu] nav").innerText()).includes("Home") && await k.locator("[data-testid=app-lang]").count() === 0, "courier: Amharic off → English again, no switch");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n").slice(0, 6).join(" / ")}`);
  } finally {
    await b.close();
    sql(`update products set name_am = $am$${origAm}$am$ where sku = 'SMP-CH-001'`);
    if (origAbout) sql(`update website_settings set value = $ab$${origAbout}$ab$::jsonb where key = 'about'`);
    sql(`delete from website_settings where key = 'languages'; update profiles set is_active = false where id = '${courier}'`);
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
