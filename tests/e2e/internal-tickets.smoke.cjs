/**
 * Internal requests: a staff member opens an engineering ticket, an access request and an approval request;
 * Engineering works the ticket (only sees engineering tickets); the Super Admin approves access (given at once)
 * and rejects an approval (reason required); yellow menu marker; couriers cannot open the section.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/internal-tickets.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin, badgesReady, serviceLogin } = require("./_admin.cjs");
const { ensureCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });

async function newRequest(page, kind, title, opts = {}) {
  await page.goto(`${B}/service/internal?tab=new`);
  await page.locator(`label:has([data-testid=kind-${kind}])`).click();
  if (opts.for) await page.selectOption("[data-testid=ticket-for]", opts.for);
  if (opts.permission) await page.selectOption("[data-testid=ticket-permission]", opts.permission);
  if (opts.label) await page.locator("[data-testid=ticket-labels] input[name^=value_]").first().fill(opts.label);
  if (opts.category) await page.selectOption("[data-testid=ticket-category]", opts.category);
  if (opts.priority) await page.selectOption("select[name=priority]", opts.priority);
  if (opts.caller) {
    await page.check("[data-testid=caller-toggle]");
    await page.selectOption("[data-testid=caller-kind]", opts.caller.kind);
    if (opts.caller.userId) await page.fill("[data-testid=caller-user-id]", opts.caller.userId);
    if (opts.caller.phone) await page.fill("[data-testid=caller-phone]", opts.caller.phone);
  }
  await page.fill("[data-testid=ticket-title]", title);
  await page.fill("[data-testid=ticket-body]", `${title} — details for the test run ${RUN}`);
  await page.click("button:has-text('Send request')");
  await page.waitForURL(/\/service\/internal\/[0-9a-f-]{36}$/, { timeout: 15000 });
  return new URL(page.url()).pathname.split("/").pop();
}

(async () => {
  sql("delete from rate_limits");
  const staffEmail = `itstaff-${RUN}@example.com`, engEmail = `iteng-${RUN}@example.com`, courEmail = `itcour-${RUN}@example.com`;
  const sid = await ensureCustomer(staffEmail, "ItStaffE2E2026x");
  const eid = await ensureCustomer(engEmail, "ItEngE2E2026x");
  const cid = await ensureCustomer(courEmail, "ItCourE2E2026x");
  const mgrEmail = `itmgr-${RUN}@example.com`;
  const mid = await ensureCustomer(mgrEmail, "ItMgrE2E2026x");
  sql(`insert into profiles (id, full_name, role_id) select '${mid}', 'Manager ${RUN}', id from admin_roles where key = 'manager'`);
  sql(`insert into profiles (id, full_name, role_id) select '${sid}', 'Ticket Staff ${RUN}', id from admin_roles where key = 'staff'`);
  sql(`update profiles set manager_id = '${mid}' where id = '${sid}'`);
  sql(`insert into profiles (id, full_name, role_id) select '${eid}', 'Engineer ${RUN}', id from admin_roles where key = 'engineering'`);
  sql(`insert into profiles (id, full_name, role_id) select '${cid}', 'Courier ${RUN}', id from admin_roles where key = 'courier'`);
  const b = await chromium.launch();
  try {
    // staff: three requests
    const s = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    await adminLogin(s, B, staffEmail, "ItStaffE2E2026x");
    check(await s.locator('aside a[href="/admin/service"]').count() === 1, "staff: “Service portal” in the admin menu");
    await serviceLogin(s, B, staffEmail);
    await s.goto(`${B}/service`);
    check(await s.locator('aside a[href="/service/internal"]').count() === 1, "staff: “Internal tickets” in the service portal menu");
    const eng = await newRequest(s, "engineering", `Receipt upload spins ${RUN}`, { category: "bug", priority: "high", label: "Payment page" });
    check(sql(`select fields ->> 'Page or app' from internal_tickets where id = '${eng}'`) === "Payment page" && await s.locator("[data-testid=iticket-fields]").count() === 1,
      "template: its labels are filled in and shown on the request");
    const num = sql(`select number from internal_tickets where id = '${eng}'`);
    check(/^REQ-\d{6}$/.test(num) && (await s.locator("[data-testid=iticket-status]").innerText()) === "Open", `engineering ticket opened (${num})`);
    // access: only the manager asks, for a team member
    await s.goto(`${B}/service/internal?tab=new`);
    check(await s.locator("[data-testid=kind-access]").count() === 0, "a staff member without a team cannot ask for access");
    const m = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    await serviceLogin(m, B, mgrEmail);
    const acc = await newRequest(m, "access", `Need payments ${RUN}`, { for: sid, permission: "payments.view" });
    check((await m.locator("[data-testid=iticket-permission]").innerText()) === "See payments" && (await m.locator("[data-testid=iticket-for]").innerText()).includes(`Ticket Staff ${RUN}`),
      "the manager asks access for their team member (shown: for whom, which access)");
    // Operations: a courier phoned in → Engineering ticket with who called (found by phone)
    const cphone = `+2519${String(Date.now()).slice(-8)}`;
    sql(`update profiles set phone = '${cphone}' where id = '${cid}'`);
    const call = await newRequest(s, "engineering", `Courier app freezes ${RUN}`, { category: "bug", caller: { kind: "courier", phone: "0" + cphone.slice(4) } });
    check(sql(`select caller_kind || ':' || (caller_profile_id = '${cid}') from internal_tickets where id = '${call}'`) === "courier:true"
      && (await s.locator("[data-testid=iticket-caller]").innerText()).includes(`Courier ${RUN}`), "caller ticket: the courier is found by phone and shown");
    check(!sql(`select payload::text from notifications_outbox where event_type = 'internal_ticket' and payload->>'ticket_id' = '${call}'`).includes(cphone),
      "caller ticket: Telegram has no phone number");
    await s.goto(`${B}/service/internal?tab=new`);
    await s.check("[data-testid=caller-toggle]");
    await s.selectOption("[data-testid=caller-kind]", "customer");
    await s.fill("[data-testid=caller-user-id]", "12");
    await s.fill("[data-testid=ticket-title]", `Bad caller ${RUN}`);
    await s.fill("[data-testid=ticket-body]", "details");
    await s.click("button:has-text('Send request')");
    await toast(s, "User ID: 6 digits");
    check(true, "caller ticket: a wrong User ID is refused");
    const apr = await newRequest(s, "approval", `Toner ${RUN}`, { category: "purchase" });
    check(sql(`select count(*) from notifications_outbox where event_type = 'internal_ticket' and payload->>'ticket_id' in ('${eng}', '${acc}', '${apr}')`) === "3",
      "each request announced in the security & admin Telegram group");
    await s.goto(`${B}/service/internal`);
    check(await s.locator(`[data-testid=iticket-${num}]`).count() === 1 && (await s.locator("[data-row]").count()) === 4, "My requests lists all four");

    // engineering: queue, take, ask the requester
    const e = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    await serviceLogin(e, B, engEmail);
    await e.goto(`${B}/service`);
    await badgesReady(e);
    const enav = e.locator('aside a[href="/service/internal"]');
    check(await enav.getAttribute("data-action-needed") === "true", "engineering: menu marked yellow (open tickets in the queue)");
    await e.goto(`${B}/service/internal?tab=engineering`);
    const q = await e.locator("tbody").innerText();
    check(q.includes(num) && !q.includes(`Need payments ${RUN}`) && !q.includes(`Toner ${RUN}`), "engineering sees the engineering ticket, not access / approval requests");
    check((await e.goto(`${B}/service/internal/${acc}`)).status() === 404, "engineering cannot open someone's access request");
    await e.goto(`${B}/service/internal/${eng}`);
    await e.selectOption("[data-testid=iticket-set-status]", "waiting");
    await e.fill("input[name=note]", "Which phone?");
    await e.click("button:has-text('Update')");
    await toast(e, "Ticket updated");
    check(sql(`select status || ' ' || (assignee_id is null) from internal_tickets where id = '${eng}'`) === "waiting true", "status changed to waiting (note in the conversation)");
    await e.goto(`${B}/service/internal/${eng}`);
    await e.selectOption("[data-testid=iticket-set-status]", "in_progress");
    await e.click("button:has-text('Update')");
    await toast(e, "Ticket updated");
    check(sql(`select assignee_id from internal_tickets where id = '${eng}'`) === eid, "In progress: the engineer takes the ticket");
    await e.fill("[data-testid=iticket-reply]", "Please send a screenshot");
    await e.click("button:has-text('Send')");
    await toast(e, "Message sent");

    // requester sees the answer, replies
    await s.goto(`${B}/service/internal`);
    check(await s.locator(`[data-testid=iticket-${num}]`).locator("text=New answer").count() === 1, "requester: “New answer” marker on the ticket");
    await s.goto(`${B}/service/internal/${eng}`);
    const thread = await s.locator("[data-testid=iticket-messages]").innerText();
    check(thread.includes("Which phone?") && thread.includes("Please send a screenshot"), "requester sees the engineer's note and message");
    await s.fill("[data-testid=iticket-reply]", "Samsung A14");
    await s.click("button:has-text('Send')");
    await toast(s, "Message sent");
    await s.goto(`${B}/service/internal`);
    check(await s.locator(`[data-testid=iticket-${num}]`).locator("text=New answer").count() === 0, "marker cleared once read");

    // Super Admin: approvals
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    await serviceLogin(o, B, OWNER.email);
    await o.goto(`${B}/service/internal?tab=approvals`);
    const ap = await o.locator("tbody").innerText();
    check(ap.includes(`Manager ${RUN}`) && ap.includes("See payments"), "Super Admin: Approvals lists the requests with who asked and for what");
    await o.goto(`${B}/service/internal/${apr}`);
    await o.locator("form:has(button:has-text('Reject'))").locator("button[type=submit]").click();
    check(sql(`select status from internal_tickets where id = '${apr}'`) === "pending", "reject without a reason is not possible");
    await o.fill("[data-testid=iticket-reject-note]", "Next month");
    await o.click("button:has-text('Reject')");
    await toast(o, "Rejected");
    await o.goto(`${B}/service/internal/${acc}`);
    await o.click("button:has-text('Approve')");
    await toast(o, "Approved");
    check(sql(`select count(*) from profile_permissions where profile_id = '${sid}' and permission_key = 'payments.view'`) === "1", "access approved → the permission is given at once");
    check(sql(`select string_agg(action, ',' order by action) from audit_logs where entity_id in ('${acc}', '${apr}') and action like 'internal_ticket_%ed'`)
      === "internal_ticket_approved,internal_ticket_created,internal_ticket_created,internal_ticket_rejected", "Activity log: opened, approved, rejected");

    // requester now has Payments
    await s.goto(`${B}/service/internal/${apr}`);
    check((await s.locator("[data-testid=iticket-status]").innerText()) === "Rejected" && (await s.locator("text=Next month").count()) >= 1, "requester sees the rejection and the reason");
    await adminLogin(s, B, staffEmail, "ItStaffE2E2026x");
    check((await s.goto(`${B}/admin/payments`)).status() === 200, "requester can now open Payments");

    // couriers cannot open it
    const c = await (await b.newContext()).newPage();
    await adminLogin(c, B, courEmail, "ItCourE2E2026x").catch(() => {});
    check((await c.goto(`${B}/service/internal`)).status() !== 200 || !c.url().includes("/service/internal"), "couriers cannot open Internal requests");
  } catch (err) {
    check(false, `crashed: ${err.message.split("\n")[0]}`);
  } finally {
    await b.close();
    sql(`delete from profile_permissions where profile_id = '${sid}'; update profiles set manager_id = null where id = '${sid}'; update profiles set is_active = false where id in ('${sid}', '${eid}', '${cid}', '${mid}')`);
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
