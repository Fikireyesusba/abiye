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
const openAppMenu = async (page) => { await page.click("[data-testid=app-menu-open]"); await page.waitForSelector("[data-testid=app-menu]"); };
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });

/** The chat starts closed: "Ask {name}" opens it (no-op when it is already open). */
async function openChat(page) {
  const btn = page.locator("[data-testid=support-chat-open]");
  if (await btn.count()) { await btn.click(); await page.waitForSelector("[data-testid=support-chat]"); }
}
/** Help & support chat (customers): type a question, wait for Fikir's reply. */
async function askS(page, text) {
  await openChat(page);
  const before = await page.locator("[data-testid=support-chat-bot]").count();
  await page.fill("[data-testid=support-chat-input]", text);
  await page.click("[data-testid=support-chat-send]");
  await page.waitForFunction((n) => document.querySelectorAll("[data-testid=support-chat-bot]").length > n, before, { timeout: 20000 });
  return page.locator("[data-testid=support-chat-bot]").last();
}
const stage = (page) => page.locator("[data-testid=support-chat]").getAttribute("data-stage");
const step = (page) => page.locator("[data-testid=support-chat]").getAttribute("data-step");

(async () => {
  sql("delete from rate_limits where true; delete from app_terms where true; update fikir_settings set enabled = true");
  const custEmail = `fikir-${RUN}@example.com`;
  const cust = await ensureCustomer(custEmail, "FikirE2E2026xx");
  const courierEmail = `fcourier-${RUN}@example.com`;
  const courier = await ensureCustomer(courierEmail, "FikirE2E2026xx");
  sql(`insert into profiles (id, full_name, role_id) select '${courier}', 'Courier ${RUN}', id from admin_roles where key = 'courier'`);
  const shopEmail = `fshop-${RUN}@example.com`;
  const seller = await ensureCustomer(shopEmail, "FikirE2E2026xx");
  const shopId = sql(`insert into partner_shops (name, zone_id, address_line, phone) values ('Fikir shop ${RUN}', '40000000-0000-0000-0000-000000000001', 'Bole 1', '+251911000333') returning id`);
  sql(`insert into profiles (id, full_name, role_id) select '${seller}', 'Seller ${RUN}', id from admin_roles where key = 'partner'`);
  sql(`insert into partner_staff (profile_id, shop_id, can_manage_products) values ('${seller}', '${shopId}', true)`);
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
    check(await v.locator("text=Duty and jobs").count() === 0, "courier articles are not in the customer help center");
    await v.fill("[data-testid=kb-search]", "how to pay bank transfr");
    await v.press("[data-testid=kb-search]", "Enter");
    await v.waitForSelector("[data-testid=kb-results]");
    check(((await v.locator("[data-testid=kb-hit]").first().getAttribute("href")) ?? "").includes("/kb/"), "search (with a typo) finds articles");
    await v.goto(`${B}/kb/paying`);
    check(await v.locator("[data-testid=kb-article] h1").count() === 1 && !(await v.locator("[data-testid=kb-article]").innerText()).includes("{minutes}"), "article page renders with settings filled in");
    check((await v.goto(`${B}/kb/duty-and-jobs`)).status() === 404, "a courier article is not found on the customer site");
    // Courier / Business help centers are public pages on the website (opened in the browser from the apps, 0157).
    await v.goto(`${B}/help/courier`);
    check(await v.locator("[data-testid=kb-article-link]").count() >= 6 && await v.locator("text=How to pay for your order").count() === 0, "courier help center is public (no sign-in), courier articles only");
    check(await v.locator("[data-testid=visitor-fiki]").count() === 0, "no customer Fiki button on the courier help center");
    await v.goto(`${B}/help/business`);
    check(await v.locator("[data-testid=kb-article-link]").count() >= 5, "business help center is public");
    await v.locator("[data-testid=kb-article-link]").first().click();
    await v.waitForSelector("[data-testid=kb-article] h1");
    check(new URL(v.url()).pathname.startsWith("/help/business/"), "business article opens under /help/business");
    check((await v.goto(`${B}/help/other`)).status() === 404, "unknown help center: not found");
    check((await v.goto(`${B}/courier/kb`)).url().includes("/admin/login"), "the old in-app address still needs a courier sign-in");

    // ---- visitor, real timing (not a test browser): Fiki searches step by step for 5–10 s, then answers
    {
      const rc = await b.newContext({ viewport: { width: 1280, height: 900 } });
      await rc.addInitScript(() => Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false }));
      const r = await rc.newPage();
      await r.goto(`${B}/about`);
      await r.click("[data-testid=support-chat-open]");
      await r.waitForSelector("[data-testid=support-chat-suggestion]");
      const t0 = Date.now();
      await r.locator("[data-testid=support-chat-suggestion]").first().click();
      await r.waitForSelector("[data-testid=support-chat-research]", { timeout: 2000 });
      check(await r.locator("[data-testid=support-chat-research-step]").count() === 4 && (await r.locator("[data-testid=support-chat-status]").innerText()).includes("Searching"),
        "asking shows the search steps (understand, search, read, prepare)");
      await r.waitForFunction(() => /Searching \d+ articles/.test(document.querySelector("[data-testid=support-chat-research]")?.textContent ?? ""), null, { timeout: 8000 }).catch(() => {});
      check(/Searching \d+ articles \(\d+ sections\)/.test(await r.locator("[data-testid=support-chat-research]").innerText()), "the search says how many articles it looks through");
      await r.waitForSelector("[data-testid=support-chat-research-doc]", { timeout: 9000 }).catch(() => {});
      check(await r.locator("[data-testid=support-chat-research-doc]").count() >= 1, "it lists the articles it is reading");
      await r.waitForSelector("[data-testid=support-chat-bot]", { timeout: 15000 });
      const took = (Date.now() - t0) / 1000;
      check(took >= 4.8 && took <= 12, `the answer comes after the search (${took.toFixed(1)} s, 5–10 s)`);
      check(await r.locator("[data-testid=support-chat-research]").count() === 0 && /Checked \d+ articles in \d+ s/.test(await r.locator("[data-testid=support-chat-found]").innerText()),
        "the answer says what was checked and how long it took");
      await rc.close();
    }

    // ---- signed-in customer: Fikir lives in Help & support (no floating button on the website)
    const c = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await loginCustomer(c, B, custEmail, "FikirE2E2026xx", "/support");
    check(new URL(c.url()).pathname === "/support", "signed in (sign-in lands on the main page; then Help & support)");
    check(await c.locator("[data-testid=fikir-open]").count() === 0, "no floating Fikir button on the website");
    await c.goto(`${B}/support`);
    await c.waitForSelector("[data-testid=support-chat-closed]");
    const askBtn = c.locator("[data-testid=support-chat-open]");
    check(await c.locator("[data-testid=support-chat]").count() === 0 && (await askBtn.innerText()).trim() === "Ask Fiki", "chat starts closed: an \"Ask Fiki\" button");
    await askBtn.click();
    await c.waitForSelector("[data-testid=support-chat]");
    const focused = await c.waitForFunction(() => document.activeElement?.getAttribute("data-testid") === "support-chat-input", null, { timeout: 3000 }).then(() => true, () => false);
    check(focused, "tapping it opens the chat, ready to type");
    check(await c.locator("[data-testid=chat-ticket]").count() === 0, "no ticket option before the first question");
    // Welcome screen: the common questions (Admin → Knowledge base → Fiki → Suggested questions)
    check(await c.locator("[data-testid=support-chat-welcome]").count() === 1 && await c.locator("[data-testid=support-chat-suggestion]", { hasText: "How do I pay for my order?" }).count() === 1,
      "welcome screen lists the common questions");
    check(await c.locator("[data-testid=support-chat-disclaimer]").count() === 1 && (await c.locator("[data-testid=support-chat-status]").innerText()).includes("Online"), "header: Online; note under the text box");
    await c.click("[data-testid=support-chat-close]");
    check(await c.locator("[data-testid=support-chat]").count() === 0 && await c.locator("[data-testid=support-chat-open]").count() === 1, "the chat can be closed again");
    check(await c.locator("[data-testid=support-form-toggle]").count() === 0, "no plain ticket form before Fikir has tried");
    let m = await askS(c, "How do I pay for my order?");
    check(((await m.locator("[data-testid=support-chat-answer] a").first().getAttribute("href")) ?? "") === "/kb/paying", "answer links the source article");
    check((await m.locator("[data-testid=support-chat-answer]").innerText()).length > 60, "answer shows the article section text");
    check(await stage(c) === "followup" && await c.locator("[data-testid=chat-yes]").count() === 1 && await c.locator("[data-testid=chat-no]").count() === 1, "after an answer: anything else? (yes / no)");
    check(await c.locator("[data-testid=chat-ticket]").count() === 0 && await c.locator("[data-testid=chat-not-helped]").count() === 1, "after an answer: \"That didn't help\" instead of a ticket button");
    check(await c.locator("[data-testid=support-form-toggle]").count() === 0, "after a helpful-looking answer: still no plain form");
    await c.click("[data-testid=chat-no]");
    await c.waitForTimeout(800);
    check(await stage(c) === "closed" && await c.locator("[data-testid=support-chat-input]").count() === 0, "No → chat closed");
    check(sql(`select count(*) from fikir_messages m join fikir_conversations c on c.id = m.conversation_id where c.user_id = '${cust}' and m.feedback = 1`) === "1", "No (it helped) → helpful feedback saved");

    // Typed "no" closes too.
    await c.click("[data-testid=chat-new]");
    await askS(c, "How do I pay for my order?");
    await c.fill("[data-testid=support-chat-input]", "no thanks");
    await c.click("[data-testid=support-chat-send]");
    check(await stage(c) === "closed", "typing “no thanks” closes the chat");

    // Keeps asking: after 3 questions the team takes over.
    await c.click("[data-testid=chat-new]");
    for (const q of ["How do I pay for my order?", "how long does delivery take", "how do I change my password"]) {
      await askS(c, q);
      if (await stage(c) !== "followup" && await stage(c) !== "noanswer") await c.waitForTimeout(300);
      if (q !== "how do I change my password") await c.click("[data-testid=chat-yes]");
    }
    await c.click("[data-testid=chat-yes]");
    check(await stage(c) === "ticket" && await step(c) === "topic" && (await c.locator("[data-testid=support-chat-messages]").innerText()).includes("Let's get our team on this"),
      "keeps asking → Fikir starts a ticket (asks the topic)");

    // Order topics need an order number in the right shape.
    await c.click("[data-testid=chat-topic-order]");
    check(await step(c) === "order", "order topic → asks which order");
    await c.fill("[data-testid=support-chat-input]", "hello");
    await c.click("[data-testid=support-chat-send]");
    check(await c.locator("[data-testid=support-chat-hint]").count() === 1 && await step(c) === "order", "not an order number → asked again");

    // Asking for a ticket / a person before any question: Fikir asks for the problem first.
    await c.click("[data-testid=support-chat-restart]");
    await c.fill("[data-testid=support-chat-input]", "I want to talk to a person");
    await c.click("[data-testid=support-chat-send]");
    await c.waitForSelector("[data-testid=support-chat-say]:has-text('Tell me what the problem is first')", { timeout: 20000 });
    check(await stage(c) === "chat" && await c.locator("[data-testid=support-chat-bot]").count() === 0 && await c.locator("[data-testid=chat-topic-app]").count() === 0,
      "\"talk to a person\" first → Fikir asks what the problem is (no ticket yet)");
    // The answer did not help → ticket, and the answer is marked not helpful.
    m = await askS(c, "How do I pay for my order?");
    await c.click("[data-testid=chat-not-helped]");
    check(await stage(c) === "ticket" && await step(c) === "topic", "\"That didn't help\" → Fikir starts a ticket");
    check(sql(`select count(*) from fikir_messages m join fikir_conversations v on v.id = m.conversation_id where v.user_id = '${cust}' and m.feedback = -1`) === "1",
      "the answer is counted as not helpful");

    // No answer → ticket, Fikir asking each detail.
    await c.click("[data-testid=support-chat-restart]");
    m = await askS(c, "how do I fix the carburettor of a tractor");
    check((await m.getAttribute("data-outcome")) === "no_answer" && await stage(c) === "noanswer", "unrelated question: no made-up answer, ticket offered");
    check(await c.locator("[data-testid=support-form-toggle]").count() === 1, "Fikir could not help: the plain form is offered too");
    await c.click("[data-testid=chat-ticket]");
    await c.click("[data-testid=chat-topic-app]");
    check(await step(c) === "title" && await c.locator("[data-testid=chat-use-title]").count() === 1, "topic without an order → asks for a title (suggests the question)");
    await c.fill("[data-testid=support-chat-input]", `Tractor ${RUN}`);
    await c.click("[data-testid=support-chat-send]");
    check(await step(c) === "impact", "then how bad it is");
    await c.click("[data-testid=chat-impact-high]");
    await c.fill("[data-testid=support-chat-input]", "short");
    await c.click("[data-testid=support-chat-send]");
    check(await c.locator("[data-testid=support-chat-hint]").count() === 1, "details too short → asked for more");
    await c.fill("[data-testid=support-chat-input]", "The app shows an error when I open my orders.");
    await c.click("[data-testid=support-chat-send]");
    const summary = await c.locator("[data-testid=support-chat-summary]").innerText();
    check(summary.includes(`Tractor ${RUN}`) && summary.includes("Serious problem"), "summary to check before sending");
    await c.click("[data-testid=chat-send-ticket]");
    const link = c.locator("[data-testid=support-chat-ticket-link]");
    await link.waitFor({ timeout: 20000 });
    check(((await link.getAttribute("href")) ?? "").startsWith("/support/"), "ticket sent; link to the ticket shown");
    check(sql(`select category || '|' || (details like '%carburettor%') || '|' || (details like '%open my orders%') from support_tickets where user_id = '${cust}' and subject = 'Tractor ${RUN}'`) === "app|true|true",
      "ticket created with the topic, the details and the conversation");
    check(sql(`select count(*) from fikir_conversations where user_id = '${cust}' and ticket_id is not null`) === "1", "conversation remembers its ticket");
    await c.waitForSelector(`[data-testid=my-tickets] >> text=Tractor ${RUN}`, { timeout: 15000 });
    check(true, "My tickets shows the new ticket");

    // ---- courier: own knowledge base + Fikir in the app
    const k = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await adminLogin(k, B, courierEmail, "FikirE2E2026xx", "/courier");
    await k.goto(`${B}/courier/kb`);
    check(new URL(k.url()).pathname === "/help/courier", "old in-app knowledge base address goes to the help center");
    await k.goto(`${B}/courier`);
    await openAppMenu(k);
    check((await k.locator("[data-testid=kb-link]").getAttribute("target")) === "_blank" && (await k.locator("[data-testid=kb-link]").getAttribute("href")) === "/help/courier", "menu → Help center opens in the browser");
    await k.keyboard.press("Escape");
    check(await k.locator("[data-testid=fikir-open]").count() === 0, "no floating Fikir button in the courier app");
    await k.goto(`${B}/courier/requests`);
    check(await k.locator("[data-testid=support-chat-open]").count() === 1 && await k.locator("[data-testid=support-chat]").count() === 0, "courier: \"Ask Fiki\" button, chat closed until tapped");
    check((await k.locator("[data-testid=help-center]").getAttribute("target")) === "_blank", "courier Support: Help center opens in the browser");
    m = await askS(k, "how do I go on duty");
    check(((await m.locator("[data-testid=support-chat-answer] a").first().getAttribute("href")) ?? "").startsWith("/help/courier/") && (await m.locator("[data-testid=support-chat-answer] a").first().getAttribute("target")) === "_blank", "courier: Fikir in Support answers from courier articles (opened in the browser)");
    await k.click("[data-testid=support-chat-restart]");
    await askS(k, "how do I fix the carburettor of a tractor");
    await k.click("[data-testid=chat-ticket]");
    check(await k.locator("[data-testid=chat-topic-earnings]").count() === 1 && await k.locator("[data-testid=chat-topic-wallet]").count() === 0, "courier: courier topics");
    await k.click("[data-testid=chat-topic-earnings]");
    check(await step(k) === "title", "courier: no order step");
    await k.fill("[data-testid=support-chat-input]", `Courier pay ${RUN}`);
    await k.click("[data-testid=support-chat-send]");
    await k.click("[data-testid=chat-impact-critical]");
    await k.fill("[data-testid=support-chat-input]", "My earnings for yesterday are missing from the list.");
    await k.click("[data-testid=support-chat-send]");
    await k.click("[data-testid=chat-send-ticket]");
    const kl = k.locator("[data-testid=support-chat-ticket-link]");
    await kl.waitFor({ timeout: 20000 });
    check(((await kl.getAttribute("href")) ?? "").startsWith("/courier/requests/"), "courier: ticket sent, link to it in Help & requests");
    check(sql(`select category || '|' || impact || '|' || (details like '%carburettor%') from support_tickets where subject = 'Courier pay ${RUN}'`) === "earnings|critical|true",
      "courier: ticket with the topic, how bad and the conversation");
    await k.waitForSelector(`text=Courier pay ${RUN}`, { timeout: 15000 });
    check(await k.locator("[data-testid=new-ticket]").count() === 0, "courier: no plain form before Fikir has tried");

    // ---- Abiye Business: the same in Help & requests, with shop topics
    const sh = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await adminLogin(sh, B, shopEmail, "FikirE2E2026xx", "/business");
    await sh.goto(`${B}/business/requests`);
    check(await sh.locator("[data-testid=fikir-open]").count() === 0 && await sh.locator("[data-testid=support-chat-open]").count() === 1, "shop: \"Ask Fiki\" button in Help & requests (no floating button)");
    await askS(sh, "how do I fix the carburettor of a tractor");
    await sh.click("[data-testid=chat-ticket]");
    check(await sh.locator("[data-testid=chat-topic-team]").count() === 1, "shop: shop topics");
    // ---- admin: articles, visibility, settings, insights
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    await adminLogin(o, B, OWNER.email, OWNER.password);
    await o.goto(`${B}/admin/knowledge-base?tab=articles&app=customer&edit=new`);
    const f = o.locator("[data-testid=kb-article-form]");
    await f.locator("input[name=slug]").fill(`gift-${RUN}`);
    await f.locator("select[name=category]").selectOption("Offers");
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
    // search the article list (by a word in the text, then something that matches nothing)
    await o.goto(`${B}/admin/knowledge-base?tab=articles&app=customer`);
    await o.fill("[data-testid=kb-search-input]", "zebrapaper");
    await o.press("[data-testid=kb-search-input]", "Enter");
    await o.waitForURL(/q=zebrapaper/);
    const found = await o.locator("[data-testid=kb-row]").allInnerTexts();
    check(found.length >= 1 && found.every((t) => t.includes("Gift wrapping")), "admin KB: search finds articles by a word in the text");
    await o.goto(`${B}/admin/knowledge-base?tab=articles&app=customer&q=${encodeURIComponent("nothing,matches(this)")}`);
    check(await o.locator("[data-testid=kb-row]").count() === 0 && await o.locator("[data-testid=kb-search-clear]").count() === 1, "admin KB: no match → empty list, odd characters are harmless");
    await c.goto(`${B}/support`);
    m = await askS(c, "do you have zebrapaper gift wrapping");
    check(((await m.locator("[data-testid=support-chat-answer] a").first().getAttribute("href")) ?? "") === `/kb/gift-${RUN}`, "Fikir answers from the new article without a rebuild");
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
    await toast(o, "Fiki is switched off");
    await c.goto(`${B}/support`);
    check(await c.locator("[data-testid=support-chat]").count() === 0 && await c.locator("[data-testid=support-form]").count() === 1, "switched off: Help & support shows the ticket form only");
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
