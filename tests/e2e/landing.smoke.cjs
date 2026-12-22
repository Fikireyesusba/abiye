/**
 * Laptop layout (same top bar as phones, full width, menu top-left) and the admin-managed
 * landing page for visitors (Admin → Settings → Landing page).
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/landing.smoke.cjs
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
  sql("delete from rate_limits; delete from website_settings where key = 'landing'; update website_settings set value = value || '{\"shop\": true, \"signup\": true}' where key = 'services'");
  const langBefore = sql("select value::text from website_settings where key = 'languages'");
  const b = await chromium.launch();
  try {
    // ── Laptop: same top bar as the phone, full width ──
    const v = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await v.goto(`${B}/`);
    const deptLinks = await v.locator("header a[href='/cosmetics'], header a[href='/electronics']").count();
    check(deptLinks === 0, "laptop header: no Cosmetics / Electronics links (same as phones)");
    const logo = await v.locator("header a[href='/']").first().boundingBox();
    check(logo && logo.x < 48 && await v.locator("header button[aria-controls=account-menu]").count() === 0, `laptop, signed out: logo at the top left, no side menu (x=${logo && Math.round(logo.x)})`);
    check(await v.locator("header [data-testid=visitor-nav]:visible a").count() === 5 && await v.locator("header [data-testid=visitor-nav] a[href='/news']").count() >= 1 && await v.locator("header [data-testid=visitor-nav] a[href='/careers']").count() >= 1 && await v.locator("header a[href='/kb']").count() === 0, "laptop, signed out: Home, News, Careers, About us, Contact in the top bar (Knowledge base only in the footer)");
    // With a logo (as on the live site) the name is not repeated next to it; without one, the initial + name stay.
    const home = v.locator("header a[href='/']").first();
    check(await home.locator("img").count() === 0 || !(await home.innerText()).trim(), "laptop: a logo is not followed by the business name");
    const header = await v.locator("header > div").nth(0).boundingBox().catch(() => null);
    const main = await v.locator("main > div").last().boundingBox();
    check(main && main.width > 1300, `laptop: page uses the full width (${main && Math.round(main.width)}px)`);
    check(!header || header.width > 1300, "laptop: header uses the full width");
    // default landing sections (nothing saved yet)
    check(await v.locator("[data-testid=home-steps] li").count() === 3, "default: How it works with 3 standard steps");
    check(await v.locator("[data-testid=home-partners] [data-testid=home-sell-cta]").count() === 1 && await v.locator("[data-testid=home-courier-cta][href='/apply?type=courier']").count() === 1,
      "default: Sell on Abiye / Become a courier cards (link to the application form)");
    check(await v.locator("[data-testid=home-stats], [data-testid=home-reviews], [data-testid=announcement-bar]").count() === 0, "default: no numbers, reviews or announcement until the admin adds them");
    check(await v.locator("[data-testid=home-why]").count() <= 1 && await v.locator("[data-testid=home-visit]").count() === 1, "default: Visit us shown");
    if (await v.locator("[data-testid=home-why]").count() === 1) {
      const y = async (id) => (await v.locator(`[data-testid=${id}]`).boundingBox()).y;
      const [py, wy, vy] = [await y("home-partners"), await y("home-why"), await y("home-visit")];
      check(py < wy && wy < vy, "Why shop with us sits between Grow with us and Visit or contact us");
    }

    // ── Admin edits the landing page ──
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    await adminLogin(o, B, OWNER.email, OWNER.password);
    await o.goto(`${B}/admin/settings?tab=landing`);
    check(await o.locator("nav a:has-text('Landing page')").count() >= 1, "Settings has a Landing page tab");
    await edit(o, "[name=announcement_en]");
    await o.check("[data-testid=landing-announcement_on]");
    await o.fill("[name=announcement_en]", `Free delivery this week ${RUN}`);
    await o.fill("[name=announcement_am]", `ነጻ ማድረስ ${RUN}`);
    await o.fill("[name=announcement_link]", "javascript:alert(1)");
    await o.click("button:has-text('Save landing page')");
    await o.waitForSelector("[data-sonner-toast]:has-text('Check')");
    check(sql("select count(*) from website_settings where key = 'landing'") === "0", "unsafe link refused (nothing saved)");
    await o.fill("[name=announcement_link]", "/shop");
    await o.check("[data-testid=landing-stats_on]");
    await o.fill("[name=stat_value_0]", "5,000+");
    await o.fill("[name=stat_label_0_en]", "Happy customers");
    await o.fill("[name=stat_value_1]", "24h");
    await o.fill("[name=stat_label_1_en]", "Delivery in the city");
    await o.fill("[name=step_title_0_en]", `Pick ${RUN}`);
    await o.fill("[name=step_text_0_en]", "Find what you like");
    await o.fill("[name=step_title_1_en]", "Get it");
    await o.check("[data-testid=landing-reviews_on]");
    await o.fill("[name=review_name_0]", "Hana");
    await o.fill("[name=review_text_0_en]", `Fast and friendly ${RUN}`);
    await o.selectOption("[name=review_stars_0]", "4");
    await o.fill("[name=courier_link]", "https://t.me/abiye_couriers");
    await o.uncheck("[data-testid=landing-visit_on]");
    await o.click("button:has-text('Save landing page')");
    await o.waitForSelector("[data-sonner-toast]:has-text('Landing page saved')");
    check(sql("select is_public and (value->>'announcement_on')::boolean from website_settings where key = 'landing'") === "t", "saved as a public setting (first save creates it)");

    await v.goto(`${B}/`);
    const bar = v.locator("[data-testid=announcement-bar]");
    check((await bar.innerText()).includes(`Free delivery this week ${RUN}`) && await bar.locator("a[href='/shop']").count() === 1, "announcement bar with link at the top");
    const track = v.locator("[data-testid=announcement-track]");
    const x1 = (await track.boundingBox()).x; await v.waitForTimeout(700); const x2 = (await track.boundingBox()).x;
    check(x2 < x1, `announcement text moves from right to left (${Math.round(x1)} → ${Math.round(x2)})`);
    await v.mouse.wheel(0, 2500);
    await v.waitForTimeout(400);
    const top = await bar.boundingBox();
    check(await v.evaluate(() => window.scrollY) > 300 && top && top.y >= -1 && top.y < 5 && await v.locator("header").first().isVisible(), "announcement bar and header stay at the top while scrolling");
    await v.mouse.wheel(0, -2500);
    check(await v.locator("[data-testid=home-stats] dd:text-is('5,000+')").count() === 1 && await v.locator("[data-testid=home-stats] > dl > div").count() === 2, "numbers under the headline");
    check(await v.locator("[data-testid=home-steps] li").count() === 2 && (await v.locator("[data-testid=home-steps]").innerText()).includes(`Pick ${RUN}`), "How it works: the admin's 2 steps");
    const rev = v.locator("[data-testid=home-reviews] li");
    check(await rev.count() === 1 && (await rev.innerText()).includes(`Fast and friendly ${RUN}`) && await rev.locator("[aria-label='4 out of 5 stars']").count() === 1, "customer review with 4 stars");
    const courier = v.locator("[data-testid=home-courier-cta]");
    check(await courier.getAttribute("href") === "https://t.me/abiye_couriers" && await courier.getAttribute("target") === "_blank", "Become a courier → admin's link, new tab");
    check(await v.locator("[data-testid=home-visit]").count() === 0, "Visit us turned off");
    await v.goto(`${B}/kb`);
    check(await v.locator("[data-testid=announcement-bar]").count() === 1, "announcement bar on other pages too");

    // Amharic: Amharic announcement
    sql(`insert into website_settings (key, value, is_public) values ('languages', '{"customer": true, "courier": false, "shop": false}', true)
      on conflict (key) do update set value = website_settings.value || '{"customer": true}'`);
    await v.context().addCookies([{ name: "NEXT_LOCALE", value: "am", url: B }]);
    await v.goto(`${B}/`);
    check((await v.locator("[data-testid=announcement-bar]").innerText()).includes(`ነጻ ማድረስ ${RUN}`), "Amharic: Amharic announcement");
    check((await v.locator("[data-testid=home-partners] h2").innerText()).includes("ያድጉ"), "Amharic: partner section in Amharic");
    // Phone, signed out (Amharic on): the language switch and the page links must not overlap, in both languages.
    const pn = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage();
    for (const lang of ["en", "am"]) {
      await pn.context().addCookies([{ name: "NEXT_LOCALE", value: lang, url: B }]);
      await pn.goto(`${B}/`);
      const sw = await pn.locator("header [data-testid=site-lang]:visible").boundingBox();
      const links = await pn.locator("header [data-testid=visitor-nav]:visible a").evaluateAll((as) => as.map((a) => { const r = a.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }));
      const hit = (r) => sw && r.x < sw.x + sw.width && sw.x < r.x + r.w && r.y < sw.y + sw.height && sw.y < r.y + r.h;
      check(!!sw && links.length === 5 && !links.some(hit) && await pn.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `phone (${lang}): language switch next to the basket, page links in their own row, nothing overlaps`);
    }
    await pn.context().close();
    await v.context().clearCookies();

    // Signed-in customers: announcement yes, advertising sections no
    const email = `landing-${RUN}@example.com`;
    await ensureCustomer(email, "LandingE2E2026x");
    const c = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await loginCustomer(c, B, email, "LandingE2E2026x");
    await c.goto(`${B}/`);
    check(await c.locator("[data-testid=announcement-bar]").count() === 1, "signed in: announcement bar shown");
    check(await c.locator("[data-testid=home-stats], [data-testid=home-steps], [data-testid=home-partners], [data-testid=home-reviews]").count() === 0, "signed in: no advertising sections");

    // Phone: same top bar
    const ph = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true })).newPage();
    await ph.goto(`${B}/`);
    check(await ph.locator("header a[href='/cosmetics'], header a[href='/electronics']").count() === 0 && await ph.locator("[data-testid=home-steps]").count() === 1, "phone: same top bar, landing sections shown");
    const overflow = await ph.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(!overflow, "phone: no sideways scrolling");
  } catch (e) {
    check(false, `crashed: ${e.message}`);
  } finally {
    sql("delete from website_settings where key = 'landing'");
    sql(langBefore ? `update website_settings set value = '${langBefore.replace(/'/g, "''")}'::jsonb where key = 'languages'` : "delete from website_settings where key = 'languages'");
    await b.close();
    console.log(results.join("\n"));
    const failed = results.filter((r) => r.startsWith("FAIL")).length;
    console.log(`\n${results.length - failed}/${results.length} passed`);
    process.exit(failed ? 1 : 0);
  }
})();
