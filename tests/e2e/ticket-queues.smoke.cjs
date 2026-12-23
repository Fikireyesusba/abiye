/**
 * Ticket queues (0116, 0182): the Super Admin adds an agent to the L1 queue; tickets always wait in the queue until a
 * member takes them (no automatic assignment); each queue has its own menu entry; other queues are read only; a
 * sound + banner alerts the agent when a colleague assigns them a ticket; internal notes are separate from the chat.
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
    check(owner(t1) === "none", "a new ticket waits in L1");

    // 0166: going on duty (Available) shows the shift timer; 0182: nothing is handed out automatically
    const s = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await serviceLogin(s, B, mail, "AgentE2E2026x");
    check(await s.locator("[data-testid=ticket-availability]").count() === 0, "no ticket switch in the top bar");
    await s.click("[data-testid=duty-toggle]");
    await s.click("[data-testid=work-status-available]");
    await s.waitForSelector("[data-testid=shift-timer]", { timeout: 15000 });
    const t0 = await s.locator("[data-testid=shift-time]").innerText();
    await s.waitForTimeout(2200);
    check(/^\d+:\d\d:\d\d$/.test(t0) && (await s.locator("[data-testid=shift-time]").innerText()) !== t0, `shift timer runs (${t0})`);
    const t2 = ticket(buyer, `New ${RUN}`);
    await s.waitForTimeout(3000);
    check(owner(t1) === "none" && owner(t2) === "none", "on duty: tickets still wait in the queue (no automatic assignment)");

    // one menu entry per queue, each with its count
    await s.goto(`${B}/service/queues`);
    await s.waitForURL(/\/service\/queues\/l1/);
    for (const slug of ["l1", "l2", "l3", "hr", "finance"]) check(await s.locator(`nav a[href="/service/queues/${slug}"]`).count() >= 1, `side menu: ${slug} queue`);
    check((await s.getAttribute("[data-testid=queue-membership]", "data-member")) === "yes", "L1: member banner");
    // take a waiting ticket from the list
    const waitingRow = s.locator("[data-testid=queue-ticket]").filter({ hasText: `Waiting ${RUN}` });
    await waitingRow.locator("[data-testid=queue-take] button").click();
    await toast(s, "Ticket updated");
    check(owner(t1) === uid, "Take: the ticket is theirs");

    // another queue: read only (not a member)
    await s.click('nav a[href="/service/queues/l2"]');
    await s.waitForURL(/\/service\/queues\/l2/);
    check((await s.getAttribute("[data-testid=queue-membership]", "data-member")) === "no" && await s.locator("[data-testid=queue-take]").count() === 0,
      "L2: read only, no Take buttons");

    // a colleague assigns a ticket to them → the portal rings
    await o.goto(`${B}/service/customer/${t2}`);
    await o.selectOption("select[name=assignee]", uid);
    await o.click("button:has-text('Save')");
    await toast(o, "Ticket updated");
    const ringBanner = await s.waitForSelector("[data-testid=ticket-ringing]", { timeout: 30000 });
    const t2Number = sql(`select ticket_number from support_tickets where id = '${t2}'`);
    check((await ringBanner.innerText()).includes(t2Number) && Number(await s.evaluate(() => document.documentElement.dataset.ticketRing ?? 0)) >= 1,
      "assigned by a colleague: the portal rings and shows the ticket number");
    await ringBanner.click();
    await s.waitForURL(new RegExp(`/service/customer/${t2}`));
    check(await s.locator("[data-testid=ticket-ringing]").count() === 0, "opening the ticket stops the alert");

    // the ticket page: requester chat and internal notes are separate
    check(await s.locator("[data-testid=chat-internal]").count() === 0, "no internal switch in the requester chat");
    await s.click("[data-testid=note-add]");
    await s.fill("[data-testid=note-input]", `Checked the order history ${RUN}`);
    await s.click("[data-testid=note-save]");
    await toast(s, "Note saved");
    await s.waitForSelector(`[data-testid=note]:has-text("Checked the order history ${RUN}")`);
    check(sql(`select internal from support_ticket_messages where ticket_id = '${t2}' and body like 'Checked the order history%'`) === "t", "note saved as internal");
    check(await s.locator(`[data-testid=chat-messages]:has-text("Checked the order history ${RUN}")`).count() === 0, "the note is not in the requester chat");
    await s.fill("[data-testid=chat-input]", `Hello from support ${RUN}`);
    await s.click("[data-testid=chat-send]");
    await s.waitForSelector(`[data-testid=chat-messages]:has-text("Hello from support ${RUN}")`);
    check(sql(`select internal from support_ticket_messages where ticket_id = '${t2}' and body like 'Hello from support%'`) === "f"
      && await s.locator(`[data-testid=note]:has-text("Hello from support")`).count() === 0, "a chat reply goes to the requester, not to the notes");

    // escalated to L2: the agent (not an L2 member) can read it but not change it
    sql(`update support_tickets set level = 2, assigned_to = null where id = '${t2}'`);
    await s.reload();
    check(await s.locator("[data-testid=read-only]").count() === 1 && await s.locator("[data-testid=note-add]").count() === 0
      && await s.locator("[data-testid=chat-input]").count() === 0, "after escalation: read only for a non-member");

    await s.goto(`${B}/service/queues/l1?state=mine`);
    check(await s.locator("[data-testid=queue-ticket]").count() === 1, "Taken by me lists their ticket");

    await o.reload();
    await o.goto(`${B}/service/queues/members`);
    check((await o.locator(`[data-testid=queue-member][data-person="${mid}"] [data-testid=member-status]`).innerText()).includes("available"), "Super Admin sees the agent as available");
    await s.click("[data-testid=duty-toggle]"); // Log out lives in the status menu
    await s.click("[data-testid=work-status-logout]");
    await s.waitForURL(/\/admin\/login/);
    check(sql(`select available from private.ticket_agents where profile_id = '${uid}'`) === "f", "signing out (off duty) ends availability");
    const t3 = ticket(buyer, `Later ${RUN}`);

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
    await o.goto(`${B}/service/queues/l1`);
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
