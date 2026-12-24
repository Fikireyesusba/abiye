/**
 * 0177: Service portal (/service; service.abiye.site in production). Incidents (INC-), requests (REQ-) and changes (CHG-)
 * with their own fields, the requester card, mandatory resolution code + notes, the change flow with approval, the
 * customer ticket moved here (resolution notes sent to the customer, linked incident), lookup by number, old admin
 * addresses forwarding here.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/service-portal.smoke.cjs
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
const PW = "ServiceE2E2026x";
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });
const text = async (page, sel) => ((await page.locator(sel).first().textContent()) ?? "").trim();
const submitOf = (page, field) => page.click(`form:has(${field}) button[type=submit]`);
const idOf = (page) => new URL(page.url()).pathname.split("/").pop();

async function resolve(page, code, notes, status) {
  if (status) await page.selectOption("[data-testid=resolve-status]", status);
  await page.selectOption("[data-testid=resolve-code]", code);
  await page.fill("[data-testid=resolve-notes]", notes);
  await submitOf(page, "[data-testid=resolve-notes]");
}

(async () => {
  sql("delete from rate_limits where true");
  const engMail = `sp-eng-${RUN}@example.com`, staffMail = `sp-staff-${RUN}@example.com`, apprMail = `sp-appr-${RUN}@example.com`, custMail = `sp-cust-${RUN}@example.com`;
  const eng = await ensureCustomer(engMail, PW), staff = await ensureCustomer(staffMail, PW), appr = await ensureCustomer(apprMail, PW);
  const cust = await ensureCustomer(custMail, PW);
  sql(`insert into profiles (id, full_name, role_id) values ('${eng}', 'Eng ${RUN}', (select id from admin_roles where key = 'engineering'))`);
  sql(`insert into profiles (id, full_name, role_id) values ('${staff}', 'Staff ${RUN}', (select id from admin_roles where key = 'staff'))`);
  sql(`insert into profiles (id, full_name, role_id) values ('${appr}', 'Approver ${RUN}', (select id from admin_roles where key = 'manager'))`);
  sql(`insert into profile_permissions (profile_id, permission_key) values ('${appr}', 'changes.approve') on conflict do nothing`);
  // A customer ticket (REQ-), in L1.
  const custTicket = sql(`insert into support_tickets (user_id, category, subject, details) values ('${cust}', 'other', 'Photo upload fails ${RUN}', 'The photo upload does not work on my phone.') returning id`);

  const browser = await chromium.launch();
  const ctxOf = async () => (await browser.newContext({ viewport: { width: 1360, height: 950 } })).newPage();
  const s = await ctxOf(), e = await ctxOf(), a = await ctxOf();
  for (const p of [s, e, a]) p.on("dialog", (d) => d.accept());
  try {
    // Staff: the admin menu has one "Service portal" entry; it opens the portal.
    await adminLogin(s, B, staffMail, PW);
    check(await s.locator('aside a[href="/admin/service"]').count() === 1, "admin menu: Service portal");
    check(await s.locator('aside a[href="/service/internal"]').count() === 0, "ticket pages left the admin menu");
    await s.goto(`${B}/admin/service`);
    check(new URL(s.url()).pathname === "/admin/login" && (await text(s, "h1")) === "Abiye Service", "Service portal asks for its own sign-in");
    check((await s.locator("label[for=password]").innerText()) === "Password", "with the normal password (0190)");
    // The same person stays signed in to the admin portal in another browser while signing in to the service portal.
    const adm = await ctxOf();
    await adminLogin(adm, B, staffMail, PW);
    await serviceLogin(s, B, staffMail, PW);
    await adm.goto(`${B}/admin`);
    check(new URL(adm.url()).pathname === "/admin", "service sign-in does not sign the admin portal out (0190)");
    await adm.close();
    check(new URL(s.url()).pathname === "/service", "Service portal opens /service");
    check((await text(s, "[data-testid=shell-brand]")).includes("Abiye Service"), "own frame: Abiye Service");
    check(await s.locator("[data-testid=service-stats]").isVisible(), "dashboard counters");
    // old addresses forward
    await s.goto(`${B}/admin/internal-tickets?tab=new`);
    check(s.url().endsWith("/service/internal?tab=new"), "old /admin/internal-tickets forwards");

    // Incident: fields are required; priority from impact × urgency.
    await s.goto(`${B}/service/new`);
    check(await s.locator("[data-testid=new-incident]").isVisible() && await s.locator("[data-testid=new-change]").isVisible(), "create: incident / request / change");
    await s.click("[data-testid=new-incident]");
    await s.fill("[data-testid=rec-title]", `Checkout button dead ${RUN}`);
    await s.fill("[data-testid=rec-body]", "Customers cannot press Pay on the checkout page since this morning.");
    await s.selectOption("[data-testid=rec-service]", "website");
    await s.selectOption("[data-testid=rec-impact]", "high");
    await s.selectOption("[data-testid=rec-urgency]", "high");
    check((await text(s, "[data-testid=rec-priority]")).includes("P2 High"), "priority shown from the matrix (P2)");
    await s.click("button:has-text('Submit incident')");
    await s.waitForURL(/\/service\/internal\/[0-9a-f-]{36}/, { timeout: 20000 });
    const inc = idOf(s);
    const incNo = sql(`select number from internal_tickets where id = '${inc}'`);
    check(/^INC-\d{6}$/.test(incNo), `incident number ${incNo}`);
    check((await s.locator("h1").first().innerText()).includes(incNo), "number in the title");
    check((await text(s, "[data-testid=requester-card]")).includes(`Staff ${RUN}`), "requester card: who asked");
    check(sql(`select priority || '/' || urgency || '/' || affected_service from internal_tickets where id = '${inc}'`) === "high/high/website", "stored: priority, urgency, service");

    // Request + change
    await s.goto(`${B}/service/new?type=request`);
    await s.fill("[data-testid=rec-title]", `New headset ${RUN}`);
    await s.fill("[data-testid=rec-body]", "My headset is broken, I need a new one please.");
    await s.click("button:has-text('Submit request')");
    await s.waitForURL(/\/service\/internal\/[0-9a-f-]{36}/, { timeout: 20000 });
    const req = idOf(s);
    check(/^REQ-\d{6}$/.test(sql(`select number from internal_tickets where id = '${req}'`)), "request number REQ-");

    await s.goto(`${B}/service/new?type=change`);
    await s.fill("[data-testid=rec-title]", `Upgrade payment library ${RUN}`);
    await s.fill("[data-testid=rec-body]", "Move the payment library to the new version.");
    await s.selectOption("[data-testid=rec-service]", "payments");
    await s.selectOption("[data-testid=rec-impact]", "other");
    await s.selectOption("[data-testid=rec-urgency]", "low");
    await s.selectOption("[data-testid=rec-change-type]", "normal");
    await s.selectOption("[data-testid=rec-risk]", "moderate");
    await s.fill("[data-testid=rec-start]", "2027-02-01T22:00");
    await s.fill("[data-testid=rec-end]", "2027-02-01T23:00");
    await s.fill("[data-testid=rec-implementation_plan]", "1. Deploy the new version. 2. Watch the logs.");
    await s.fill("[data-testid=rec-backout_plan]", "Redeploy the previous version from Vercel.");
    await s.fill("[data-testid=rec-test_plan]", "Pay a test order with each method.");
    await s.click("button:has-text('Submit change')");
    await s.waitForURL(/\/service\/internal\/[0-9a-f-]{36}/, { timeout: 20000 });
    const chg = idOf(s);
    check(/^CHG-\d{6}$/.test(sql(`select number from internal_tickets where id = '${chg}'`)), "change number CHG-");
    check((await text(s, "[data-testid=change-phases] [data-current]")) === "Assess", "change starts at Assess");
    check(sql(`select to_char(planned_start at time zone 'Europe/Warsaw', 'HH24:MI') from service_changes where ticket_id = '${chg}'`) === "22:00", "planned window in Warsaw time");

    // Lists + lookup
    await s.goto(`${B}/service/incidents?scope=opened_by_me`);
    check(await s.locator(`[data-testid=service-row][data-number="${incNo}"]`).count() === 1, "Incidents list → Opened by me");
    await s.goto(`${B}/service/r?q=${incNo.toLowerCase()}`);
    check(s.url().includes(`/service/internal/${inc}`), "search box: a number opens the record");

    // Engineering: resolve needs a code + notes (≥ 10).
    await serviceLogin(e, B, engMail);
    await e.goto(`${B}/service/internal/${inc}`);
    check(await e.locator("[data-testid=iticket-set-status] option[value=resolved]").count() === 0, "plain status list has no Resolved (code needed)");
    await e.selectOption("[data-testid=class-urgency]", "medium");
    await submitOf(e, "[data-testid=class-urgency]");
    await toast(e, "Saved");
    check(sql(`select priority from internal_tickets where id = '${inc}'`) === "normal", "classification change recomputes priority (P3)");
    await e.selectOption("[data-testid=resolve-code]", "solved_permanently");
    await e.fill("[data-testid=resolve-notes]", "short");
    await submitOf(e, "[data-testid=resolve-notes]");
    await e.waitForTimeout(800);
    check(sql(`select status from internal_tickets where id = '${inc}'`) === "open", "notes under 10 characters: not resolved");
    await resolve(e, "solved_permanently", "Fixed the button handler and deployed.");
    await toast(e, "Resolved");
    check(sql(`select status || '/' || resolution_code from internal_tickets where id = '${inc}'`) === "resolved/solved_permanently", "incident resolved with its code");
    await e.reload();
    check((await text(e, "[data-testid=resolution-code]")) === "Solved (permanently)", "resolution shown on the record");

    // Change flow: engineer → Authorize; approver approves; engineer → Implement → Review → Close.
    await e.goto(`${B}/service/internal/${chg}`);
    await e.click("button:has-text('Move to Authorize')");
    await toast(e, "Change updated");
    await serviceLogin(a, B, apprMail);
    await a.goto(`${B}/service/approvals`);
    check(await a.locator(`[data-testid=service-row]`).filter({ hasText: `Upgrade payment library ${RUN}` }).count() === 1, "Change approvals lists it");
    await a.goto(`${B}/service/internal/${chg}`);
    await a.click("button:has-text('Approve change')");
    await toast(a, "Change updated");
    check(sql(`select phase || '/' || (approved_by = '${appr}') from service_changes where ticket_id = '${chg}'`) === "scheduled/true", "approved → Scheduled");
    await e.goto(`${B}/service/internal/${chg}`);
    check((await text(e, "[data-testid=change-approved]")).includes(`Approver ${RUN}`), "who approved is shown");
    await e.click("button:has-text('Move to Implement')");
    await toast(e, "Change updated");
    await e.reload();
    await e.click("button:has-text('Move to Review')");
    await toast(e, "Change updated");
    await e.reload();
    await resolve(e, "successful", "Deployed, all payment methods tested.");
    await toast(e, "Closed");
    check(sql(`select t.status || '/' || c.phase || '/' || t.resolution_code from internal_tickets t join service_changes c on c.ticket_id = t.id where t.id = '${chg}'`) === "closed/closed/successful", "change closed after Review");

    // Customer ticket in the service portal: requester card, linked incident, resolution notes sent to the customer.
    sql(`insert into profile_permissions (profile_id, permission_key) values ('${eng}', 'queue.level_one'), ('${eng}', 'support.view'), ('${eng}', 'support.manage') on conflict do nothing;
         insert into private.ticket_queue_members (profile_id, level) values ('${eng}', 1) on conflict do nothing`); // 0182: only queue members work its tickets
    await e.goto(`${B}/service/customer/${custTicket}`);
    const custNo = sql(`select ticket_number from support_tickets where id = '${custTicket}'`);
    check(/^REQ-\d{6}$/.test(custNo) && (await e.locator("h1").first().innerText()).includes(custNo), `customer ticket is a request (${custNo})`);
    check((await text(e, "[data-testid=requester-card]")).includes("Customer"), "requester card on customer tickets");
    await e.fill("[data-testid=raise-body]", "Upload from phones fails for this customer, check the upload service.");
    await e.selectOption("[data-testid=raise-service]", "customer_app");
    await e.selectOption("[data-testid=raise-impact]", "other");
    await e.selectOption("[data-testid=raise-urgency]", "medium");
    await submitOf(e, "[data-testid=raise-body]");
    await toast(e, "raised");
    const linked = sql(`select related_number from support_tickets where id = '${custTicket}'`);
    check(/^INC-\d{6}$/.test(linked), `linked incident raised (${linked})`);
    await e.reload();
    await resolve(e, "information_provided", "Please update the app, the upload works again.", "resolved");
    await toast(e, "Resolved");
    check(sql(`select count(*) from support_ticket_messages where ticket_id = '${custTicket}' and body = 'Please update the app, the upload works again.' and from_staff and not internal`) === "1", "resolution notes sent to the customer");

    // Old customer-ticket address forwards; unknown number → not found
    await e.goto(`${B}/admin/support/${custTicket}`);
    check(e.url().includes(`/service/customer/${custTicket}`), "old /admin/support/<id> forwards");
    check((await e.goto(`${B}/service/r/INC-999999`)).status() === 404, "unknown number: not found");
  } catch (err) {
    check(false, `crashed: ${err.message.split("\n")[0]}`);
    await Promise.all([s, e, a].map((p, i) => p.screenshot({ path: `/tmp/service-${i}.png` }).catch(() => {})));
  } finally {
    await browser.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
