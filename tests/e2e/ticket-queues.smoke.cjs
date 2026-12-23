/**
 * Ticket queues (0116): the Super Admin adds an agent to the L1 queue; while nobody is available tickets wait; the agent
 * switches "Available for tickets" on and gets the waiting ticket, then new ones (longest idle first); not available →
 * new tickets wait again. A sound + banner alerts the agent when a ticket is assigned.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/ticket-queues.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin, serviceLogin } = require("./_admin.cjs");
const { ensureCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });
const ticket = (user, subject) => sql(`insert into support_tickets (user_id, category, subject, details) values ('${user}', 'other', '${subject}', 'Please help me with this question') returning id`);
const owner = (id) => sql(`select coalesce(assigned_to::text, 'none') from support_tickets where id = '${id}'`);

(async () => {
  // nobody else available in local data, so the test controls who gets tickets
  sql("delete from rate_limits; update private.ticket_agents set available = false, available_since = null; update support_tickets set status = 'closed' where assigned_to is null and status in ('open', 'in_progress')");
  const mail = `agent-${RUN}@example.com`;
  const uid = await ensureCustomer(mail, "AgentE2E2026x");
  sql(`insert into profiles (id, full_name, role_id) values ('${uid}', 'Agent ${RUN}', (select id from admin_roles where key = 'staff'));
       insert into profile_permissions (profile_id, permission_key) values ('${uid}', 'queue.level_one')`);
  const mid = sql(`select member_id from customer_accounts where id = '${uid}'`);
  const buyer = await ensureCustomer(`ticketbuyer-${RUN}@example.com`, "TicketBuyer2026x");
  const b = await chromium.launch();
  try {
    // Super Admin adds the agent to L1
    const o = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await serviceLogin(o, B, "owner@abiye.local", process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026");
    await o.goto(`${B}/service/queues`);
    await o.click("[data-testid=queue-members-link]");
    const row = o.locator(`[data-testid=queue-member][data-person="${mid}"]`);
    check((await row.innerText()).includes("not in a queue"), "Queue members: the agent is listed, not in a queue yet");
    await row.locator("button:has-text('Add to L1')").click();
    await toast(o, "Added to L1");
    check(sql(`select count(*) from private.ticket_queue_members where profile_id = '${uid}' and level = 1`) === "1", "agent added to the L1 queue");

    const t1 = ticket(buyer, `Waiting ${RUN}`);
    check(owner(t1) === "none", "nobody available: the ticket waits in L1");

    // 0166: no "Available for tickets" switch — going on duty (Available) is enough; the top bar shows the shift timer
    const s = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await serviceLogin(s, B, mail, "AgentE2E2026x");
    check(await s.locator("[data-testid=ticket-availability]").count() === 0, "no ticket switch in the top bar");
    await s.click("[data-testid=duty-toggle]");
    await s.click("[data-testid=work-status-available]");
    await s.waitForSelector("[data-testid=shift-timer]", { timeout: 15000 });
    const t0 = await s.locator("[data-testid=shift-time]").innerText();
    await s.waitForTimeout(2200);
    check(/^\d+:\d\d:\d\d$/.test(t0) && (await s.locator("[data-testid=shift-time]").innerText()) !== t0, `shift timer runs (${t0})`);
    for (let i = 0; i < 20 && owner(t1) !== uid; i++) await s.waitForTimeout(500);
    check(owner(t1) === uid && sql(`select on_duty from profiles where id = '${uid}'`) === "t", "on duty: the waiting ticket is given to them automatically");
    const t2 = ticket(buyer, `New ${RUN}`);
    check(owner(t2) === uid, "a new ticket goes to the available agent automatically");
    // sound alert: within 15 s the portal rings and shows a banner until the ticket is opened
    const ringBanner = await s.waitForSelector("[data-testid=ticket-ringing]", { timeout: 30000 });
    const t2Number = sql(`select ticket_number from support_tickets where id = '${t2}'`);
    check((await ringBanner.innerText()).includes(t2Number) && Number(await s.evaluate(() => document.documentElement.dataset.ticketRing ?? 0)) >= 1,
      "assigned ticket: the portal rings and shows the ticket number");
    await ringBanner.click();
    await s.waitForURL(new RegExp(`/service/customer/${t2}`));
    check(await s.locator("[data-testid=ticket-ringing]").count() === 0, "opening the ticket stops the alert");
    await s.goto(`${B}/service/queues`);
    await s.reload();
    check((await s.locator("[data-testid=my-open-tickets]").innerText()).trim() === "2", "header: 2 open tickets");
    await s.click("[data-testid=my-open-tickets]");
    await s.waitForURL(/state=mine/);
    check(await s.locator("[data-testid=queue-ticket]").count() === 2, "Assigned to me lists their 2 tickets");

    await o.reload();
    check((await o.locator(`[data-testid=queue-member][data-person="${mid}"] [data-testid=member-status]`).innerText()).includes("available"), "Super Admin sees the agent as available");

    await s.click("[data-testid=duty-toggle]");
    await s.click("[data-testid=work-status-break]");
    for (let i = 0; i < 20 && sql(`select available from private.ticket_agents where profile_id = '${uid}'`) !== "f"; i++) await s.waitForTimeout(500);
    const t3 = ticket(buyer, `Later ${RUN}`);
    check(owner(t3) === "none", "on a break: new tickets wait in the queue");
    await s.click("[data-testid=duty-toggle]");
    await s.click("[data-testid=work-status-available]");
    for (let i = 0; i < 20 && owner(t3) !== uid; i++) await s.waitForTimeout(500);
    check(owner(t3) === uid, "back to Available: the waiting ticket is given to them");
    await s.click("[data-testid=duty-toggle]"); // Log out lives in the status menu
    await s.click("[data-testid=work-status-logout]");
    await s.waitForURL(/\/admin\/login/);
    check(sql(`select available from private.ticket_agents where profile_id = '${uid}'`) === "f", "signing out (off duty) ends availability");

    // ---- priority: rules page (Super Admin) and changing a ticket's priority
    await o.goto(`${B}/service/queues`);
    await o.click("[data-testid=priority-rules-link]");
    await o.waitForSelector("[data-testid=priority-rules]");
    check((await o.locator("[data-testid=rule-app-critical]").inputValue()) === "1" && (await o.locator("[data-testid=rule-payment-other]").inputValue()) === "2",
      "Priority rules: cannot access = P1, money topic “something else” = P2");
    await o.selectOption("[data-testid=rule-product-other]", "2");
    await o.locator("[data-testid=priority-rule][data-topic=product] form").filter({ has: o.locator("[data-testid=rule-product-other]") }).locator("button:has-text('Save')").click();
    await o.waitForSelector("[data-sonner-toast]:has-text('Saved: P2')");
    check(sql(`select priority from private.ticket_priority_rules where scope = 'support' and category = 'product' and impact = 'other'`) === "2", "rule changed");
    sql(`update private.ticket_priority_rules set priority = 3 where scope = 'support' and category = 'product' and impact = 'other'`);
    await o.goto(`${B}/service/customer/${t3}`);
    await o.selectOption("[data-testid=priority-select]", "1");
    await o.click("button:has-text('Change priority')");
    await o.waitForSelector("[data-sonner-toast]:has-text('Priority set to P1')");
    await o.goto(`${B}/service/queues?level=1`);
    check((await o.locator("[data-testid=queue-ticket]").first().getAttribute("data-priority")) === "1", "staff set P1: it is listed first in the queue");
  } catch (err) {
    check(false, `crashed: ${err.message.split("\n")[0]}`);
  } finally {
    await b.close();
    sql(`update profiles set is_active = false, on_duty = false where id = '${uid}'`);
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
