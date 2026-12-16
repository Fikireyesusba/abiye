/**
 * 0131: "Become a partner / courier" application form (/apply) → stored for staff → Admin → Applications
 * (status, note, delete) + Telegram alert without name or phone; duplicates, honeypot, Amharic, landing links.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/apply.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin } = require("./_admin.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
// Two unused Ethiopian mobile numbers for this run.
const n = String(Date.now()).slice(-8);
const SHOP_PHONE = `+2519${n}`;
const COURIER_PHONE = `+2517${n}`;
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });

async function fillCommon(f, name, phone) {
  await f.locator("input[name=fullName]").fill(name);
  await f.locator("input[name=phone]").fill(`0${phone.slice(4)}`);
  await f.locator("input[name=city]").fill("Adama");
  await f.locator("input[name=consent]").check();
}

(async () => {
  sql("delete from rate_limits where true");
  const langs = sql("select value::text from website_settings where key = 'languages'");
  const b = await chromium.launch();
  try {
    const c = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();

    // ---- landing cards lead to the form
    await c.goto(`${B}/`);
    check(await c.locator("[data-testid=home-courier-cta][href='/apply?type=courier']").count() === 1, "home: Become a courier → /apply?type=courier");

    check(await c.locator("[data-testid=home-sell-cta][href='/apply?type=shop']").count() === 1, "home: Sell on Abiye → /apply?type=shop");
    await c.goto(`${B}/apply`);
    check(await c.locator("[data-testid=apply-form] input[type=radio][name=kind]").count() === 2, "/apply without a type: choose shop or courier");

    // ---- shop application (Sell on Abiye: shop form only)
    await c.goto(`${B}/apply?type=shop`);
    let f = c.locator("[data-testid=apply-form]");
    check(await f.locator("[data-testid=apply-shop]").count() === 1 && await f.locator("[data-testid=apply-courier]").count() === 0
      && await f.locator("input[type=radio][name=kind]").count() === 0 && (await c.locator("h1").first().innerText()).startsWith("Sell on"), "?type=shop: shop form only, titled Sell on …");
    await fillCommon(f, `Shop Applicant ${RUN}`, SHOP_PHONE);
    await f.locator("input[name=email]").fill(`shop-${RUN}@example.com`);
    await f.locator("input[name=businessName]").fill(`Corner ${RUN}`);
    await f.locator("textarea[name=products]").fill("Phones and chargers");
    await f.locator("[data-testid=apply-shop] input[name=hasLicence]").check();
    await f.locator("button[type=submit]").click();
    await c.waitForSelector("[data-testid=apply-done]", { timeout: 20000 });
    const shopNo = sql(`select number from partner_applications where phone = '${SHOP_PHONE}' and kind = 'shop'`);
    check(/^AP-\d+$/.test(shopNo) && (await c.locator("[data-testid=apply-done]").innerText()).includes(shopNo), `shop application saved and number shown (${shopNo})`);
    check(sql(`select business_name || '|' || has_licence || '|' || status || '|' || locale from partner_applications where number = '${shopNo}'`) === `Corner ${RUN}|true|new|en`, "shop details stored, status new");
    const payload = sql(`select payload::text from notifications_outbox where event_type = 'partner_application' and payload->>'number' = '${shopNo}'`);
    check(payload.includes(shopNo) && !payload.includes("Shop Applicant") && !payload.includes(SHOP_PHONE.slice(4)), "staff Telegram alert queued without name or phone");

    // ---- same phone again: already applied
    await c.goto(`${B}/apply?type=shop`);
    f = c.locator("[data-testid=apply-form]");
    await fillCommon(f, `Shop Applicant ${RUN}`, SHOP_PHONE);
    await f.locator("input[name=businessName]").fill(`Corner ${RUN}`);
    await f.locator("button[type=submit]").click();
    await c.waitForSelector("text=You already applied with this phone number", { timeout: 20000 });
    check(sql(`select count(*) from partner_applications where phone = '${SHOP_PHONE}'`) === "1", "second application with the same phone is refused");

    // ---- courier application (?type=courier)
    await c.goto(`${B}/apply?type=courier`);
    f = c.locator("[data-testid=apply-form]");
    check(await f.locator("[data-testid=apply-courier]").count() === 1 && await f.locator("[data-testid=apply-shop]").count() === 0
      && await f.locator("input[type=radio][name=kind]").count() === 0 && (await c.locator("h1").first().innerText()).startsWith("Deliver with"), "?type=courier: courier form only, titled Deliver with …");
    await fillCommon(f, `Courier Applicant ${RUN}`, COURIER_PHONE);
    await f.locator("select[name=vehicle]").selectOption("motorbike");
    await f.locator("button[type=submit]").click();
    await c.waitForSelector("[data-testid=apply-done]", { timeout: 20000 });
    const courierNo = sql(`select number from partner_applications where phone = '${COURIER_PHONE}' and kind = 'courier'`);
    check(/^AP-\d+$/.test(courierNo) && sql(`select vehicle || '|' || has_licence from partner_applications where number = '${courierNo}'`) === "motorbike|false", `courier application saved (${courierNo})`);

    // ---- honeypot: bots get a fake success, nothing stored
    const before = sql("select count(*) from partner_applications");
    await c.goto(`${B}/apply?type=courier`);
    f = c.locator("[data-testid=apply-form]");
    await fillCommon(f, "Bot", `+2519${String(Number(n) + 1).padStart(8, "0").slice(-8)}`);
    await f.locator("select[name=vehicle]").selectOption("car");
    await f.locator("input[name=website]").evaluate((el) => { el.value = "http://spam"; });
    await f.locator("button[type=submit]").click();
    await c.waitForSelector("[data-testid=apply-done]", { timeout: 20000 });
    check(sql("select count(*) from partner_applications") === before, "honeypot filled: nothing stored");

    // ---- Amharic
    sql(`insert into website_settings (key, value, is_public) values ('languages', '{"customer": true, "courier": false, "shop": false}', true) on conflict (key) do update set value = excluded.value`);
    const am = await b.newContext({ viewport: { width: 400, height: 900 } });
    await am.addCookies([{ name: "NEXT_LOCALE", value: "am", url: B }]);
    const ap = await am.newPage();
    await ap.goto(`${B}/apply`);
    check((await ap.locator("main").innerText()).includes("አመልክ") || /[\u1200-\u137F]/.test(await ap.locator("h1").first().innerText()), "Amharic version of the form");
    check(await ap.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "phone width: no sideways scroll");

    // ---- admin: list, status + note, delete
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    o.on("dialog", (d) => d.accept());
    await adminLogin(o, B, OWNER.email, OWNER.password);
    await o.goto(`${B}/admin/applications`);
    check(await o.locator(`a[href="/admin/applications"]`).first().count() === 1, "Applications in the admin menu");
    let card = o.locator(`[data-testid=application][data-number="${shopNo}"]`);
    check(await card.count() === 1 && (await card.innerText()).includes(`Corner ${RUN}`), "shop application listed under Shops → New");
    await o.goto(`${B}/admin/applications?kind=courier&q=${encodeURIComponent(`0${COURIER_PHONE.slice(4)}`)}`);
    check(await o.locator("[data-testid=application]").count() === 1 && await o.locator(`[data-number="${courierNo}"]`).count() === 1, "Couriers tab: search by phone finds the courier application");

    await o.goto(`${B}/admin/applications?kind=shop`);
    card = o.locator(`[data-testid=application][data-number="${shopNo}"]`);
    await card.locator("select[name=status]").selectOption("contacted");
    await card.locator("input[name=note]").fill("Called, visiting Monday");
    await card.locator("button:has-text('Save')").click();
    await toast(o, "Saved.");
    check(sql(`select status || '|' || staff_note || '|' || (reviewed_by is not null) from partner_applications where number = '${shopNo}'`) === "contacted|Called, visiting Monday|true", "status and note saved");
    check(sql(`select count(*) from audit_logs where action = 'application_reviewed' and entity_id = '${shopNo}'`) === "1", "change written to the activity log");
    await o.goto(`${B}/admin/applications?kind=shop&status=contacted`);
    card = o.locator(`[data-testid=application][data-number="${shopNo}"]`);
    await card.locator("button:has-text('Delete')").click();
    await toast(o, "Deleted.");
    check(sql(`select count(*) from partner_applications where number = '${shopNo}'`) === "0", "application deleted");

    // ---- a role without partner / courier rights cannot open it
    const s = await (await b.newContext()).newPage();
    check((await s.goto(`${B}/admin/applications`)).url().includes("/admin/login"), "signed out: Applications needs sign-in");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    sql(langs ? `update website_settings set value = '${langs}'::jsonb where key = 'languages'` : "delete from website_settings where key = 'languages'");
    sql(`delete from partner_applications where phone in ('${SHOP_PHONE}', '${COURIER_PHONE}')`);
    await b.close();
    console.log(results.join("\n"));
    const failed = results.filter((r) => r.startsWith("FAIL")).length;
    console.log(failed ? `${failed} FAILED` : `all ${results.length} passed`);
    process.exit(failed ? 1 : 0);
  }
})();
