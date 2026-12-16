/**
 * Knowledge base (public for customers, per app for couriers and shops) and Fikir, the assistant that answers
 * only from published articles: answers, feedback, "no answer" → ticket with the chat, admin articles/settings/insights.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/fikir.smoke.cjs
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

async function ask(page, text) {
  const before = await page.locator("[data-testid=fikir-bot-msg]").count();
  await page.fill("[data-testid=fikir-input]", text);
  await page.click("[data-testid=fikir-send]");
  await page.waitForFunction((n) => document.querySelectorAll("[data-testid=fikir-bot-msg]").length > n, before, { timeout: 20000 });
  return page.locator("[data-testid=fikir-bot-msg]").last();
}

(async () => {
  sql("delete from rate_limits where true; delete from app_terms where true; update fikir_settings set enabled = true");
  const custEmail = `fikir-${RUN}@example.com`;
  const cust = await ensureCustomer(custEmail, "FikirE2E2026xx");
  const courierEmail = `fcourier-${RUN}@example.com`;
  const courier = await ensureCustomer(courierEmail, "FikirE2E2026xx");
  sql(`insert into profiles (id, full_name, role_id) select '${courier}', 'Courier ${RUN}', id from admin_roles where key = 'courier'`);
  const b = await chromium.launch();
  try {
    // ---- public knowledge base, old Help page gone
    const v = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    const help = await v.goto(`${B}/help`);
    check(help.status() === 404, "the old Help page is gone");
    await v.goto(`${B}/`);
    check(await v.locator('[data-testid=footer-links] a[href="/kb"]').count() === 1, "signed-out footer links the knowledge base");
    check(await v.locator("[data-testid=fikir-open]").count() === 0, "signed-out visitors do not get Fikir");
    await v.goto(`${B}/kb`);
    check(await v.locator("[data-testid=kb-article-link]").count() >= 10, "public /kb lists the customer articles");
    check(await v.locator("text=Duty and jobs").count() === 0, "courier articles are not public");
    await v.fill("[data-testid=kb-search]", "how to pay bank transfr");
    await v.press("[data-testid=kb-search]", "Enter");
    await v.waitForSelector("[data-testid=kb-results]");
    check(((await v.locator("[data-testid=kb-hit]").first().getAttribute("href")) ?? "").includes("/kb/"), "search (with a typo) finds articles");
    await v.goto(`${B}/kb/paying`);
    check(await v.locator("[data-testid=kb-article] h1").count() === 1 && !(await v.locator("[data-testid=kb-article]").innerText()).includes("{minutes}"), "article page renders with settings filled in");
    check((await v.goto(`${B}/kb/duty-and-jobs`)).status() === 404, "a courier article is not found on the customer site");
    check((await v.goto(`${B}/courier/kb`)).url().includes("/admin/login"), "courier knowledge base needs a courier sign-in");

    // ---- signed-in customer: Fikir answers, feedback, no answer → ticket
    const c = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await loginCustomer(c, B, custEmail, "FikirE2E2026xx", "/");
    await c.click("[data-testid=fikir-open]");
    await c.waitForSelector("[data-testid=fikir-panel]");
    check(await c.locator("[data-testid=fikir-suggestion]").count() >= 3, "Fikir shows suggested questions");
    let m = await ask(c, "How do I pay for my order?");
    check(((await m.locator("[data-testid=fikir-answer] a").first().getAttribute("href")) ?? "") === "/kb/paying", "answer links the source article");
    check((await m.locator("[data-testid=fikir-answer]").innerText()).length > 60, "answer shows the article section text");
    await m.locator("[data-testid=fikir-helpful]").click();
    await m.locator("[data-testid=fikir-feedback-done]").waitFor();
    await c.waitForTimeout(800);
    check(sql(`select count(*) from fikir_messages m join fikir_conversations c on c.id = m.conversation_id where c.user_id = '${cust}' and m.feedback = 1`) === "1", "helpful feedback saved");
    m = await ask(c, "how do I fix the carburettor of a tractor");
    check((await m.getAttribute("data-outcome")) === "no_answer", "unrelated question: no made-up answer");
    await c.click("[data-testid=fikir-minimize]");
    check(await c.locator("[data-testid=fikir-panel]").count() === 0, "minimize hides the panel");
    await c.reload();
    await c.click("[data-testid=fikir-open]");
    check(await c.locator("[data-testid=fikir-bot-msg]").count() === 2, "reopened: the conversation is kept");
    await c.click("[data-testid=fikir-ticket]");
    const details = await c.inputValue("[data-testid=fikir-ticket-form] textarea[name=details]");
    check(details.includes("carburettor") && details.includes("How do I pay"), "ticket is prefilled with the conversation");
    await c.fill("[data-testid=fikir-ticket-form] input[name=subject]", `Tractor ${RUN}`);
    await c.click("[data-testid=fikir-ticket-submit]");
    const note = c.locator("[data-testid=fikir-note] a");
    await note.waitFor({ timeout: 20000 });
    check(((await note.getAttribute("href")) ?? "").startsWith("/support/"), "ticket sent; link to the ticket shown");
    check(sql(`select count(*) from support_tickets where user_id = '${cust}' and subject = 'Tractor ${RUN}'`) === "1", "ticket created in the existing support system");
    check(sql(`select count(*) from fikir_conversations where user_id = '${cust}' and ticket_id is not null`) === "1", "conversation remembers its ticket");
    check(await c.locator("[data-testid=fikir-ticket]").count() === 0, "no second ticket offered for the same chat");
    c.once("dialog", (d) => d.accept());
    await c.click("[data-testid=fikir-restart]");
    check(await c.locator("[data-testid=fikir-bot-msg]").count() === 0 && await c.locator("[data-testid=fikir-suggestion]").count() > 0, "restart starts a new conversation");

    // ---- courier: own knowledge base + Fikir in the app
    const k = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await adminLogin(k, B, courierEmail, "FikirE2E2026xx", "/courier");
    await k.goto(`${B}/courier/kb`);
    check(await k.locator("[data-testid=kb-article-link]").count() >= 6, "courier knowledge base lists courier articles");
    check(await k.locator("text=How to pay for your order").count() === 0, "courier sees no customer articles");
    await k.click("[data-testid=fikir-open]");
    m = await ask(k, "how do I go on duty");
    check(((await m.locator("[data-testid=fikir-answer] a").first().getAttribute("href")) ?? "").startsWith("/courier/kb/"), "courier Fikir answers from courier articles");

    // ---- admin: articles, visibility, settings, insights
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    await adminLogin(o, B, OWNER.email, OWNER.password);
    await o.goto(`${B}/admin/knowledge-base?tab=articles&app=customer&edit=new`);
    const f = o.locator("[data-testid=kb-article-form]");
    await f.locator("input[name=slug]").fill(`gift-${RUN}`);
    await f.locator("input[name=category]").fill("Offers");
    await f.locator("input[name=title_en]").fill(`Gift wrapping ${RUN}`);
    await f.locator("[data-testid=kb-body-en]").fill("## Gift wrapping\nWe wrap presents in zebrapaper for a small fee.");
    await f.locator("button[type=submit]").click();
    await toast(o, "Draft saved");
    check((await v.goto(`${B}/kb/gift-${RUN}`)).status() === 404, "a draft is not visible");
    const id = sql(`select id from kb_articles where slug = 'gift-${RUN}'`);
    await o.goto(`${B}/admin/knowledge-base?tab=articles&app=customer&edit=${id}`);
    await o.locator("[data-testid=kb-status]").selectOption("published");
    await f.locator("button[type=submit]").click();
    await toast(o, "live in the knowledge base");
    check((await v.goto(`${B}/kb/gift-${RUN}`)).status() === 200, "published: visible on /kb right away");
    m = await ask(c, "do you have zebrapaper gift wrapping");
    check(((await m.locator("[data-testid=fikir-answer] a").first().getAttribute("href")) ?? "") === `/kb/gift-${RUN}`, "Fikir answers from the new article without a rebuild");
    await o.goto(`${B}/admin/knowledge-base?tab=unanswered&app=customer`);
    check((await o.locator("[data-testid=fikir-unanswered-row]").allInnerTexts()).some((t) => t.includes("carburettor")), "unanswered questions listed");
    await o.goto(`${B}/admin/knowledge-base?tab=insights&app=customer`);
    check(await o.locator("[data-testid=fikir-insights]").count() === 1, "insights page");
    await o.goto(`${B}/admin/knowledge-base?tab=chats&app=customer`);
    check(await o.locator("[data-testid=fikir-conv-row]").count() >= 1, "conversations listed");
    await o.goto(`${B}/admin/knowledge-base?tab=fikir`);
    const s = o.locator("[data-testid=fikir-settings-form]");
    await s.locator("[data-testid=edit-unlock]").click();
    await s.locator("[data-testid=fikir-enabled]").uncheck();
    await s.locator("button:has-text('Save')").click();
    await toast(o, "Fikir is switched off");
    await c.goto(`${B}/`);
    check(await c.locator("[data-testid=fikir-open], [data-testid=fikir-panel]").count() === 0, "switched off: no Fikir for customers");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    sql(`update fikir_settings set enabled = true; delete from kb_articles where slug = 'gift-${RUN}'`);
    await b.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
