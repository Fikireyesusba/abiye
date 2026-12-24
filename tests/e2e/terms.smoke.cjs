/**
 * 0127: Terms & Agreement per app (Super Admin writes them; customers, couriers and shops accept each new version),
 * and staff pick the shop when adding a product.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/terms.smoke.cjs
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
  sql("delete from rate_limits where true; delete from terms_acceptances where true; delete from app_terms where true");
  const shopName = `Terms Shop ${RUN}`;
  const shop = sql(`insert into partner_shops (name, zone_id, address_line, phone, sells) values ('${shopName}', '40000000-0000-0000-0000-000000000001', 'Piassa 1', '+251911000222', true) returning id`);
  const clerkEmail = `tclerk-${RUN}@example.com`;
  const clerk = await ensureCustomer(clerkEmail, "TermsE2E2026x");
  sql(`insert into profiles (id, full_name, role_id) select '${clerk}', 'Clerk ${RUN}', id from admin_roles where key = 'partner'`);
  sql(`insert into partner_staff (profile_id, shop_id, can_manage_products) values ('${clerk}', '${shop}', true)`);
  const courierEmail = `tcourier-${RUN}@example.com`;
  const courier = await ensureCustomer(courierEmail, "TermsE2E2026x");
  sql(`insert into profiles (id, full_name, role_id) select '${courier}', 'Courier ${RUN}', id from admin_roles where key = 'courier'`);
  const custEmail = `tcust-${RUN}@example.com`;
  await ensureCustomer(custEmail, "TermsE2E2026x");
  const b = await chromium.launch();
  try {
    // ---- nothing published: apps open normally
    const s = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await adminLogin(s, B, clerkEmail, "TermsE2E2026x", "/business");
    await s.goto(`${B}/business`);
    check(await s.locator("[data-testid=terms-gate]").count() === 0, "no terms published: the Business app opens");

    // ---- Super Admin writes the shop terms
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    o.on("dialog", (d) => d.accept());
    await adminLogin(o, B, OWNER.email, OWNER.password);
    await o.goto(`${B}/admin`);
    check(await o.locator('nav a[href="/admin/terms"]').count() === 1, "Super Admin: Terms & agreements in the menu");
    await o.goto(`${B}/admin/terms?tab=shop`);
    const f = o.locator("[data-testid=terms-form]");
    await f.locator("[data-testid=edit-unlock]").click();
    await f.locator("textarea[name=body_en]").fill(`## Commission\n\nAbiye keeps 10% of each sale (${RUN}).\n\n## Payouts\n\nPaid every week.`);
    await f.locator("textarea[name=body_am]").fill(`## ኮሚሽን\n\nአብዬ ከእያንዳንዱ ሽያጭ 10% ይወስዳል (${RUN}-am).`);
    await f.locator("[data-testid=terms-publish]").click();
    await toast(o, "Version 1 published");
    check((await o.locator("[data-testid=terms-current]").innerText()).includes("Version 1"), "shop terms v1 published");

    // ---- shop must accept
    await s.goto(`${B}/business`);
    await s.waitForSelector("[data-testid=terms-gate]");
    check((await s.locator("[data-testid=terms-text]").innerText()).includes(RUN), "Business app: the terms must be accepted first");
    check(await s.locator("[data-testid=app-menu-open]").count() === 0 && await s.locator("main").count() === 0, "nothing of the app is shown until accepted");
    check(await s.locator("[data-testid=terms-accept]").isDisabled(), "accept needs the tick first");
    await s.click("[data-testid=terms-lang-am]");
    check((await s.locator("[data-testid=terms-text]").innerText()).includes(`${RUN}-am`) && (await s.locator("[data-testid=terms-accept]").innerText()).includes("ተቀበል"),
      "must-accept screen in Amharic (text and buttons)");
    await s.click("[data-testid=terms-lang-en]");
    check((await s.locator("[data-testid=terms-text]").innerText()).includes(`(${RUN}).`), "back to English");
    check((await s.locator("[data-testid=privacy-text]").innerText()).length > 50 && await s.locator("[data-testid=privacy-check]").count() === 1,
      "the privacy policy is shown too, with its own box");
    await s.check("[data-testid=terms-check]");
    check(await s.locator("[data-testid=terms-accept]").isDisabled(), "accept needs the privacy box too");
    await s.check("[data-testid=privacy-check]");
    await s.click("[data-testid=terms-accept]");
    await s.waitForSelector("[data-testid=terms-gate]", { state: "detached" });
    check(sql(`select count(*) from terms_acceptances where user_id = '${clerk}' and app = 'shop' and version = 1`) === "1", "acceptance saved with its date");
    check(sql(`select source from privacy_acceptances where user_id = '${clerk}'`) === "app", "privacy policy acceptance saved");
    // Someone who accepted the terms earlier but never the privacy policy: asked for the privacy policy only.
    sql(`delete from privacy_acceptances where user_id = '${clerk}'`);
    await s.goto(`${B}/business`);
    await s.waitForSelector("[data-testid=privacy-intro]");
    check(await s.locator("[data-testid=terms-check]").count() === 0 && await s.locator("[data-testid=privacy-check]").count() === 1, "terms already accepted: only the privacy policy is asked");
    await s.check("[data-testid=privacy-check]");
    await s.click("[data-testid=terms-accept]");
    await s.waitForSelector("[data-testid=terms-gate]", { state: "detached" });
    check(sql(`select count(*) from privacy_acceptances where user_id = '${clerk}'`) === "1", "and it is saved");
    await s.goto(`${B}/business`);
    await openAppMenu(s);
    await s.click("[data-testid=terms-link]");
    await s.waitForURL(/\/business\/terms$/);
    check((await s.locator("main").innerText()).includes(RUN) && await s.locator("[data-testid=terms-version]").count() === 1, "shop: Terms & Agreement page with the accepted version");
    await s.click("[data-testid=terms-lang-am]");
    check((await s.locator("[data-testid=terms-text]").innerText()).includes(`${RUN}-am`), "shop: Terms & Agreement page in Amharic");

    // ---- any change is a new version: everyone is asked again
    await o.goto(`${B}/admin/terms?tab=shop`);
    check(await f.locator("[data-testid=terms-new-version]").count() === 0 && await f.locator("[data-testid=terms-publish-note]").count() === 1, "admin: every publish is a new version (no correction option)");
    await f.locator("[data-testid=edit-unlock]").click();
    await f.locator("textarea[name=body_en]").fill(`## Commission\n\nAbiye keeps 12% of each sale (${RUN}-v2).`);
    // Save draft: nobody is asked yet; the draft stays when the page is opened again
    await f.locator("button:has-text('Save draft')").click();
    await toast(o, "Draft saved");
    check(sql(`select max(version) from app_terms where app = 'shop'`) === "1", "Save draft: no new version");
    await o.goto(`${B}/admin/terms?tab=shop`);
    check(await o.locator("[data-testid=terms-draft-status]").getAttribute("data-draft") === "yes"
      && (await f.locator("textarea[name=body_en]").inputValue()).includes(`${RUN}-v2`), "the draft is shown again, read-only, with Edit / Publish draft / Discard draft");
    await s.goto(`${B}/business/requests`);
    check(await s.locator("[data-testid=terms-gate]").count() === 0, "a draft is not shown to shops");
    // Edit the draft again, save, then publish it from the read-only view
    await f.locator("[data-testid=edit-unlock]").click();
    await f.locator("textarea[name=body_en]").fill(`## Commission\n\nAbiye keeps 12% of each sale (${RUN}-v2).`);
    await f.locator("button:has-text('Save draft')").click();
    await toast(o, "Draft saved");
    await o.goto(`${B}/admin/terms?tab=shop`);
    await f.locator("[data-testid=terms-publish-draft]").click();
    await toast(o, "Version 2 published");
    await o.goto(`${B}/admin/terms?tab=shop`);
    check(await o.locator("[data-testid=terms-draft-status]").getAttribute("data-draft") === "no", "publishing clears the draft");
    await s.goto(`${B}/business/requests`);
    await s.waitForSelector("[data-testid=terms-gate]");
    check((await s.locator("[data-testid=terms-text]").innerText()).includes(`${RUN}-v2`) && await s.locator("[data-testid=terms-updated]").count() === 1,
      "changed terms: asked again on any Business page (\"the terms have changed\")");

    // ---- courier and customer terms (each app separately)
    await o.goto(`${B}/admin/terms?tab=courier`);
    await f.locator("[data-testid=edit-unlock]").click();
    await f.locator("textarea[name=body_en]").fill(`## Deliveries\n\nCourier rules ${RUN}.`);
    await f.locator("[data-testid=terms-publish]").click();
    await toast(o, "Version 1 published");
    await o.goto(`${B}/admin/terms?tab=courier`);
    await f.locator("[data-testid=edit-unlock]").click();
    await f.locator("textarea[name=body_en]").fill(`## Deliveries\n\nThrow-away draft ${RUN}.`);
    await f.locator("button:has-text('Save draft')").click();
    await toast(o, "Draft saved");
    await o.goto(`${B}/admin/terms?tab=courier`);
    await f.locator("[data-testid=terms-discard]").click();
    await toast(o, "Draft discarded");
    await o.goto(`${B}/admin/terms?tab=courier`);
    check((await f.locator("textarea[name=body_en]").inputValue()).includes(`Courier rules ${RUN}`) && sql(`select max(version) from app_terms where app = 'courier'`) === "1",
      "Discard draft: back to the published text, no new version");
    await o.goto(`${B}/admin/terms?tab=customer`);
    await f.locator("[data-testid=edit-unlock]").click();
    await f.locator("textarea[name=body_en]").fill(`## Orders\n\nCustomer rules ${RUN}.`);
    await f.locator("[data-testid=terms-publish]").click();
    await toast(o, "Version 1 published");
    const c = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await adminLogin(c, B, courierEmail, "TermsE2E2026x", "/courier");
    await c.goto(`${B}/courier`);
    await c.waitForSelector("[data-testid=terms-gate]");
    check((await c.locator("[data-testid=terms-text]").innerText()).includes(`Courier rules ${RUN}`), "courier app: courier terms to accept");
    await c.click("[data-testid=terms-decline]");
    await c.waitForURL(/\/admin\/login/);
    await c.goto(`${B}/courier`);
    check(new URL(c.url()).pathname.startsWith("/admin/login"), "decline: signed out, the app cannot be used");
    check(sql(`select count(*) from terms_acceptances where user_id = '${courier}'`) === "0", "decline: nothing accepted");
    await adminLogin(c, B, courierEmail, "TermsE2E2026x", "/courier");
    await c.goto(`${B}/courier`);
    await c.waitForSelector("[data-testid=terms-gate]");
    check(true, "signing in again asks again");
    await c.check("[data-testid=terms-check]");
    if (await c.locator("[data-testid=privacy-check]").count()) await c.check("[data-testid=privacy-check]");
    await c.click("[data-testid=terms-accept]");
    await c.waitForSelector("[data-testid=terms-gate]", { state: "detached" });
    await c.goto(`${B}/courier`);
    await openAppMenu(c);
    await c.click("[data-testid=terms-link]");
    await c.waitForURL(/\/courier\/terms$/);
    check((await c.locator("main").innerText()).includes(`Courier rules ${RUN}`), "courier: Terms & Agreement page from the menu");
    const u = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await loginCustomer(u, B, custEmail, "TermsE2E2026x", "/");
    await u.waitForSelector("[data-testid=terms-gate]");
    check((await u.locator("[data-testid=terms-text]").innerText()).includes(`Customer rules ${RUN}`) && await u.locator("#main").count() === 0 && await u.locator("#account-menu, header button[aria-controls=account-menu]").count() === 0, "customer app: only the terms after sign-in (no shop until accepted)");
    await u.check("[data-testid=terms-check]");
    if (await u.locator("[data-testid=privacy-check]").count()) await u.check("[data-testid=privacy-check]");
    await u.click("[data-testid=terms-accept]");
    await u.waitForSelector("[data-testid=terms-gate]", { state: "detached" });
    await u.goto(`${B}/terms`);
    check((await u.locator("main").innerText()).includes(`Customer rules ${RUN}`), "/terms shows the published customer terms");
    const anon = await (await b.newContext()).newPage();
    await anon.goto(`${B}/`);
    check(await anon.locator("[data-testid=terms-gate]").count() === 0, "visitors who are not signed in browse without the gate");
    await o.goto(`${B}/admin/terms?tab=customer`);
    check((await o.locator("[data-testid=terms-current]").innerText()).includes("accepted by 1"), "Super Admin sees how many accepted");
    check(/accepted by \d+/.test(await o.locator("[data-testid=privacy-accepted]").innerText()), "and how many accepted the privacy policy");

    // ---- money / rules text removed from the apps (now in the terms)
    await s.check("[data-testid=terms-check]");
    await s.click("[data-testid=terms-accept]");
    await s.waitForSelector("[data-testid=terms-gate]", { state: "detached" });
    await s.goto(`${B}/business/earnings`);
    const earn = await s.locator("main").innerText();
    check(earn.includes("Next payment") && !/commission is|we keep|is deducted/i.test(earn), "Business earnings: no rules text, link to the terms");

    // ---- staff pick the shop for a new product
    await o.goto(`${B}/admin/products/new`);
    await o.selectOption("[data-testid=product-shop-select]", shop);
    await o.fill("#name_en", `Terms Shop Lamp ${RUN}`);
    await o.fill("#sku", `TS-${RUN}`);
    await o.selectOption("#category_id", { index: 1 });
    await o.fill("#price_etb", "150");
    await o.selectOption("#status", "active");
    await o.click("button:has-text('Create product')");
    await o.waitForURL(/\/admin\/products\/[0-9a-f-]+\/edit\?created=1/);
    check(sql(`select shop_id::text || '|' || review_status from products where sku = 'TS-${RUN}'`) === `${shop}|approved`, "staff create a product for a partner shop (live, approved)");
    check(await o.locator("[data-testid=partner-photos-open]").count() === 1, "staff add its photos right after creating it");
    await s.goto(`${B}/business/products`);
    check((await s.locator("main").innerText()).includes(`Terms Shop Lamp ${RUN}`), "the shop sees the product in its Business app");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    await b.close();
    sql(`delete from terms_acceptances where true; delete from app_terms where true; update products set status = 'archived' where sku like 'TS-%'; update partner_shops set sells = false where name like 'Terms Shop %'`);
  }
  console.log(results.join("\n"));
  if (results.some((r) => r.startsWith("FAIL"))) process.exit(1);
})();
