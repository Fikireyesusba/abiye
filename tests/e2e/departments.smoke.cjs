/**
 * 0128: departments managed in Admin → Categories → Departments: add one → its categories → menu link + own page;
 * hide it → gone from the shop; delete it once empty.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/departments.smoke.cjs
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
const KEY = `fashion-${RUN}`;
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });

(async () => {
  sql("delete from rate_limits where true");
  const b = await chromium.launch();
  try {
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    o.on("dialog", (d) => d.accept());
    await adminLogin(o, B, OWNER.email, OWNER.password);
    await o.goto(`${B}/admin/categories?tab=departments`);
    const list = await o.locator("[data-testid=department-list]").innerText();
    check(list.includes("Cosmetics") && list.includes("Electronics"), "Departments tab lists Cosmetics and Electronics");

    // ---- add a department
    const f = o.locator("[data-testid=department-form]");
    await f.locator("input[name=key]").fill(KEY);
    await f.locator("input[name=name_en]").fill(`Fashion ${RUN}`);
    await f.locator("input[name=name_am]").fill("ፋሽን");
    await f.locator("input[name=description_en]").fill("Clothes, shoes and bags.");
    await f.locator("input[name=sort_order]").fill("30");
    await f.locator("button:has-text('Create department')").click();
    await toast(o, `its page is /${KEY}`);
    check(sql(`select name_en || '|' || is_visible from departments where key = '${KEY}'`) === `Fashion ${RUN}|true`, "department created");
    await f.locator("input[name=key]").fill("cart");
    await f.locator("input[name=name_en]").fill("Cart");
    await f.locator("input[name=name_am]").fill("Cart");
    await f.locator("button:has-text('Create department')").click();
    await toast(o, "already a page of the shop");
    check(true, "a department cannot take the address of a shop page");

    // ---- its categories
    await o.goto(`${B}/admin/categories`);
    const cf = o.locator("form").filter({ has: o.locator("button:has-text('Create category')") });
    await cf.locator("input[name=name_en]").fill(`Fashion top ${RUN}`);
    await cf.locator("select[name=department]").selectOption(KEY);
    await cf.locator("button:has-text('Create category')").click();
    await toast(o, "Category created");
    await o.goto(`${B}/admin/categories`);
    const cf2 = o.locator("form").filter({ has: o.locator("button:has-text('Create category')") });
    await cf2.locator("input[name=name_en]").fill(`Dresses ${RUN}`);
    await cf2.locator("select[name=department]").selectOption(KEY);
    await cf2.locator("select[name=parent_id]").selectOption({ label: `Fashion top ${RUN}` });
    await cf2.locator("button:has-text('Create category')").click();
    await toast(o, "Category created");
    check(sql(`select count(*) from categories where department = '${KEY}'`) === "2", "categories created under the new department");
    await o.goto(`${B}/admin/products/new`);
    check(await o.locator(`#category_id optgroup[label="Fashion ${RUN}"] option:has-text("Dresses ${RUN}")`).count() === 1, "new product: the department's categories to choose from");

    // ---- shop: menu link, home tile, own page
    const c = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await c.goto(`${B}/`);
    check(await c.locator(`header a[href="/${KEY}"]`).count() === 0, "top bar has no department links (same as phones; departments are on the home page)");
    // Home shows departments as buttons; tapping one opens its categories and an "All of …" link to its page.
    const dept = c.locator("main button[aria-controls=home-browse-panel]", { hasText: `Fashion ${RUN}` });
    check(await dept.count() === 1, "home page shows the new department");
    if (await dept.count()) {
      await dept.click();
      check(await c.locator(`[data-testid=home-browse-all][href="/${KEY}"]`).count() === 1, "tapping it links to the department page");
    }
    const r = await c.goto(`${B}/${KEY}`);
    check(r.status() === 200 && (await c.locator("h1").first().innerText()).includes(`Fashion ${RUN}`) && (await c.locator("main").innerText()).includes("Clothes, shoes and bags."), "the department has its own page");
    check((await c.goto(`${B}/cosmetics`)).status() === 200 && (await c.locator("h1").first().innerText()).includes("Cosmetics"), "/cosmetics still works");
    check((await c.goto(`${B}/no-such-department`)).status() === 404, "unknown department: 404");

    // ---- hide it
    await o.goto(`${B}/admin/categories?tab=departments`);
    const row = o.locator(`[data-department="${KEY}"]`);
    await row.locator("summary").click();
    const ef = row.locator("form").filter({ has: o.locator("input[name=is_visible]") });
    if (await ef.locator("[data-testid=edit-unlock]").count()) await ef.locator("[data-testid=edit-unlock]").click();
    await ef.locator("input[name=is_visible]").uncheck();
    await ef.locator("button[type=submit]").click();
    await toast(o, "Department saved");
    await c.goto(`${B}/`);
    check(await c.locator(`a[href="/${KEY}"]`).count() === 0, "hidden: no menu link or home tile");
    check((await c.goto(`${B}/${KEY}`)).status() === 404, "hidden: its page is gone");

    // ---- delete: only when empty
    await o.goto(`${B}/admin/categories?tab=departments`);
    await o.locator(`[data-department="${KEY}"] summary`).click();
    check((await o.locator(`[data-department="${KEY}"]`).innerText()).includes("first move or delete its categories"), "a department with categories cannot be deleted");
    sql(`delete from categories where department = '${KEY}' and parent_id is not null; delete from categories where department = '${KEY}'`);
    await o.goto(`${B}/admin/categories?tab=departments`);
    await o.locator(`[data-department="${KEY}"] summary`).click();
    await o.locator(`[data-department="${KEY}"] button:has-text('Delete')`).click();
    await toast(o, "Department deleted");
    check(sql(`select count(*) from departments where key = '${KEY}'`) === "0", "empty department deleted");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    await b.close();
    sql(`delete from categories where department like 'fashion-%' and parent_id is not null; delete from categories where department like 'fashion-%'; delete from departments where key like 'fashion-%'`);
  }
  console.log(results.join("\n"));
  if (results.some((r) => r.startsWith("FAIL"))) process.exit(1);
})();
