/**
 * Owner document 19.12, part 1: In-store sales removed (past ones can still be voided from the order), knowledge base
 * categories (Admin → Knowledge base → Categories), and order feedback (customer → Abiye; the shop sees its own).
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/feedback-kb.smoke.cjs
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
const ADDIS = "40000000-0000-0000-0000-000000000001";

(async () => {
  sql("delete from rate_limits; update website_settings set value = value || '{\"selling\": true}' where key = 'marketplace'");
  // a marketplace shop with one product, its clerk, and a customer with a completed order from it
  const shop = sql(`insert into partner_shops (name, zone_id, address_line, phone, sells, is_pickup, commission_pct)
    values ('Feedback Shop ${RUN}', '${ADDIS}', 'Bole 3', '+251911000888', true, false, 10) returning id`);
  const clerkEmail = `fb-clerk-${RUN}@example.com`;
  const clerk = await ensureCustomer(clerkEmail, "FeedbackE2E2026x");
  sql(`insert into profiles (id, full_name, role_id) select '${clerk}', 'Clerk ${RUN}', id from admin_roles where key = 'partner'`);
  sql(`insert into partner_staff (profile_id, shop_id) values ('${clerk}', '${shop}')`);
  const pid = sql(`insert into products (slug, sku, name_en, name_am, category_id, price_etb, stock_quantity, status, shop_id, review_status, approved_at)
    select 'fb-${RUN}', 'FB-${RUN}', 'Feedback mug ${RUN}', 'Feedback mug ${RUN}', category_id, 300, 5, 'active', '${shop}', 'approved', now()
      from products where sku = 'SMP-CH-001' returning id`);
  const email = `fb-buyer-${RUN}@example.com`;
  const cust = await ensureCustomer(email, "FeedbackE2E2026x");
  const key = sql("select gen_random_uuid()");
  const order = JSON.parse(sql(`set role service_role; select public.create_order_for_user('${cust}', jsonb_build_object(
    'idempotency_key', '${key}', 'access_token_hash', encode(sha256('tok-${key}'::bytea), 'hex'), 'tracking_code_hash', encode(sha256('trk-${key}'::bytea), 'hex'),
    'locale', 'en', 'customer', jsonb_build_object('full_name', 'Buyer ${RUN}', 'phone', '+251911223344'),
    'fulfillment', jsonb_build_object('method', 'delivery', 'delivery_zone_id', '${ADDIS}', 'address_line', 'Bole, House 1'),
    'items', jsonb_build_array(jsonb_build_object('type', 'product', 'product_id', '${pid}', 'quantity', 1))))::text`));
  const oid = order.order_id;

  const b = await chromium.launch();
  try {
    // ---- staff: no In-store sales; categories
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    o.on("dialog", (d) => d.accept());
    await adminLogin(o, B, OWNER.email, OWNER.password);
    await o.goto(`${B}/admin/orders`);
    check(await o.locator("aside a[href='/admin/in-store']").count() === 0, "In-store sales is gone from the menu");
    await o.goto(`${B}/admin/in-store`);
    check(new URL(o.url()).pathname === "/admin/orders", "the old In-store address opens Orders");

    await o.goto(`${B}/admin/knowledge-base?tab=categories&app=customer`);
    const rows = o.locator("[data-testid=kb-category-row]");
    check(await rows.count() >= 5 && (await o.locator("main").innerText()).includes("ትዕዛዝ እና ክፍያ"), "Categories tab lists the categories with Amharic names");
    const cat = `Returns ${RUN}`;
    const form = o.locator("[data-testid=kb-category-form]");
    await form.locator("input[name=name_en]").fill(cat);
    await form.locator("input[name=name_am]").fill("መመለስ");
    await form.locator("input[name=sort_order]").fill("1");
    await form.locator("button[type=submit]").click();
    await toast(o, "Category added");
    check(sql(`select name_am || '|' || sort_order from kb_categories where app = 'customer' and name_en = '${cat}'`) === "መመለስ|1", "category added (Amharic name, order)");

    await o.goto(`${B}/admin/knowledge-base?tab=articles&app=customer&edit=new`);
    const opts = await o.locator("[data-testid=kb-category] option").allInnerTexts();
    check(opts.includes(cat) && opts.includes("Orders & payment"), "the article form picks from the category list");
    const af = o.locator("[data-testid=kb-article-form]");
    await af.locator("input[name=slug]").fill(`returns-${RUN}`);
    await o.selectOption("[data-testid=kb-category]", cat);
    await af.locator("input[name=title_en]").fill(`How to return ${RUN}`);
    await af.locator("[data-testid=kb-body-en]").fill("Bring the item back within 7 days with your order number.");
    await o.selectOption("[data-testid=kb-status]", "published");
    await af.locator("button[type=submit]").click();
    await toast(o, "Article saved");

    const v = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    await v.goto(`${B}/kb`);
    const firstGroup = (await v.locator("[data-testid=kb-home] section h2").first().innerText()).toLowerCase();
    check(firstGroup === cat.toLowerCase(), `the knowledge base shows categories in the list's order (first: ${firstGroup})`);
    // Amharic on for customers (Admin → Manage services) just for this check
    const oldLanguages = sql("select coalesce((select value::text from website_settings where key = 'languages'), '')");
    sql(`insert into website_settings (key, value) values ('languages', '{"customer": true, "courier": false, "shop": false}') on conflict (key) do update set value = jsonb_set(website_settings.value, '{customer}', 'true')`);
    await v.context().addCookies([{ name: "NEXT_LOCALE", value: "am", url: B }]);
    await v.goto(`${B}/kb`);
    const amText = await v.locator("[data-testid=kb-home]").innerText();
    if (oldLanguages) sql(`update website_settings set value = '${oldLanguages.replace(/'/g, "''")}'::jsonb where key = 'languages'`);
    else sql("delete from website_settings where key = 'languages'");
    check(amText.includes("መመለስ"), "in Amharic the category's Amharic name is shown");

    await o.goto(`${B}/admin/knowledge-base?tab=categories&app=customer`);
    const myRow = o.locator("[data-testid=kb-category-row]", { hasText: cat });
    check(await myRow.locator("button:has-text('Delete')").count() === 0, "a category with articles has no Delete");
    await myRow.locator("a:has-text('Edit')").click();
    await o.waitForURL(/edit=/);
    await form.locator("input[name=name_en]").fill(`${cat} & refunds`);
    await form.locator("button[type=submit]").click();
    await toast(o, "Category saved");
    check(sql(`select category from kb_articles where app = 'customer' and slug = 'returns-${RUN}'`) === `${cat} & refunds`, "renaming moves its articles with it");
    sql(`delete from kb_articles where slug = 'returns-${RUN}'`);
    await o.goto(`${B}/admin/knowledge-base?tab=categories&app=customer`);
    await o.locator("[data-testid=kb-category-row]", { hasText: cat }).locator("button:has-text('Delete')").click();
    await toast(o, "Category deleted");
    check(sql(`select count(*) from kb_categories where name_en like '${cat}%'`) === "0", "an empty category can be deleted");

    // ---- customer: feedback only once the order is completed
    const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await loginCustomer(p, B, email, "FeedbackE2E2026x", `/order-success/${oid}`);
    await p.goto(`${B}/order-success/${oid}`);
    await p.waitForSelector("h1");
    check(await p.locator("[data-testid=order-feedback]").count() === 0, "no feedback box before the order is completed");
    sql(`update orders set status = 'completed', payment_status = 'verified', payment_verified_at = now() where id = '${oid}'`);
    await p.reload();
    await p.waitForSelector("[data-testid=order-feedback-form]");
    check((await p.locator("[data-testid=order-feedback]").innerText()).includes("How was your order?"), "completed order: How was your order?");
    await p.click("[data-testid=order-feedback-send]");
    await toast(p, "Choose 1 to 5 stars");
    check(true, "stars are needed");
    await p.click("[data-testid=order-feedback-star-4]");
    await p.fill("[data-testid=order-feedback-comment]", `Good packing ${RUN}`);
    await p.click("[data-testid=order-feedback-send]");
    await toast(p, "Your feedback was sent");
    check(sql(`select rating || '|' || comment from order_feedback where order_id = '${oid}'`) === `4|Good packing ${RUN}`, "feedback saved (4 stars + comment)");
    await p.reload();
    await p.waitForSelector("[data-testid=order-feedback-saved]");
    check((await p.locator("[data-testid=order-feedback-saved]").innerText()).includes(`Good packing ${RUN}`), "after reload: your feedback is shown");
    await p.click("[data-testid=order-feedback-edit]");
    await p.click("[data-testid=order-feedback-star-5]");
    await p.click("[data-testid=order-feedback-send]");
    await toast(p, "Your feedback was sent");
    check(sql(`select rating from order_feedback where order_id = '${oid}'`) === "5", "changed to 5 stars");

    // ---- staff: Reviews → Order feedback
    await o.goto(`${B}/admin/reviews?status=feedback`);
    const fr = o.locator("[data-testid=order-feedback-row]", { hasText: order.order_number });
    check(await fr.count() === 1 && (await fr.innerText()).includes(`Good packing ${RUN}`) && (await fr.innerText()).includes(`Feedback Shop ${RUN}`),
      "Reviews → Order feedback: comment, customer and the shop");
    await o.goto(`${B}/admin/reviews?status=feedback&stars=1`);
    check(await o.locator("[data-testid=order-feedback-row]", { hasText: order.order_number }).count() === 0, "filter by stars");

    // ---- past in-store sale: voided from the order page
    const sale = sql(`select set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users where email = '${OWNER.email}'), 'role', 'authenticated', 'aal', 'aal2')::text, false);
      select (public.admin_create_instore_sale(jsonb_build_array(jsonb_build_object('product_id', (select id from products where sku = 'SMP-CH-001'), 'quantity', 1)), 'cash') ->> 'order_id')`);
    await o.goto(`${B}/admin/orders/${sale}`);
    await o.fill("[data-testid=instore-void-reason]", "Returned");
    await o.locator("button:has-text('Void sale')").click();
    await toast(o, "Sale voided");
    check(sql(`select status from orders where id = '${sale}'`) === "cancelled", "a past in-store sale is voided from its order page");

    // ---- shop: Customer feedback in the Business app (no customer name)
    const s = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await adminLogin(s, B, clerkEmail, "FeedbackE2E2026x", "/business");
    await s.goto(`${B}/business`);
    await openAppMenu(s);
    await s.click("[data-testid=business-feedback-link]");
    await s.waitForURL(/\/business\/feedback$/);
    const sr = s.locator("[data-testid=business-feedback-row]", { hasText: order.order_number });
    check(await sr.count() === 1 && (await sr.innerText()).includes(`Good packing ${RUN}`) && (await sr.innerText()).includes(`Feedback mug ${RUN}`),
      "the shop sees the feedback on its order, with its items");
    check(!(await s.locator("[data-testid=business-feedback]").innerText()).includes(`Buyer ${RUN}`), "without the customer's name");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    await b.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
