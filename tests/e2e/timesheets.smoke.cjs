/**
 * 0175: Timesheets (from duty time, corrections, submit → manager approves / sends back; HR sees all) and My team
 * (live board, switching an agent's status, performance).
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/timesheets.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin } = require("./_admin.cjs");
const { ensureCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const PW = "TimesheetE2E2026x";
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });
const submit = (page, field) => page.click(`form:has(${field}) button[type=submit]`);
const text = async (page, sel) => ((await page.locator(sel).first().textContent()) ?? "").trim();

(async () => {
  sql("delete from rate_limits where true");
  const mMail = `ts-mgr-${RUN}@example.com`, aMail = `ts-agent-${RUN}@example.com`;
  const mgr = await ensureCustomer(mMail, PW), agent = await ensureCustomer(aMail, PW);
  sql(`insert into profiles (id, full_name, role_id) values ('${mgr}', 'Mgr ${RUN}', (select id from admin_roles where key = 'manager'))`);
  sql(`insert into profiles (id, full_name, role_id, manager_id) values ('${agent}', 'Agent ${RUN}', (select id from admin_roles where key = 'staff'), '${mgr}')`);
  const week = sql("select private.week_monday((now() at time zone 'Europe/Warsaw')::date) - 7");
  // Last Monday: 09:00–12:00 on duty, 12:00–12:30 lunch, 12:30–17:00 on duty → 7 h 30 min worked.
  sql(`insert into staff_work_log (profile_id, status, started_at, ended_at) select '${agent}', s, '${week}'::timestamp at time zone 'Europe/Warsaw' + f, '${week}'::timestamp at time zone 'Europe/Warsaw' + t
       from (values ('on_duty', interval '9 hours', interval '12 hours'), ('lunch', interval '12 hours', interval '12 hours 30 minutes'), ('on_duty', interval '12 hours 30 minutes', interval '17 hours')) v(s, f, t)`);

  const browser = await chromium.launch();
  const a = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
  const m = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
  for (const p of [a, m]) p.on("dialog", (d) => d.accept());
  try {
    // Agent: own timesheet
    await adminLogin(a, B, aMail, PW);
    await a.goto(`${B}/admin/account`);
    check(await a.locator("[data-testid=account-timesheet]").isVisible(), "My account links to My timesheet");
    await a.goto(`${B}/admin/account/timesheet?week=${week}`);
    check((await text(a, "[data-testid=ts-total]")) === "7 h 30 min", "week built from duty time (lunch not counted)");
    check((await text(a, "[data-testid=ts-status]")) === "Not submitted", "status Not submitted");
    await a.selectOption("[data-testid=adj-day]", { index: 1 });
    await a.fill("[data-testid=adj-hours]", "1");
    await a.fill("[data-testid=adj-reason]", "Forgot to switch on duty");
    await submit(a, "[data-testid=adj-reason]");
    await toast(a, "Correction added");
    await a.waitForSelector("[data-testid=ts-total]:has-text('8 h 30 min')");
    check(true, "a correction (+1 h, with reason) counts");
    await submit(a, "[data-testid=ts-note]");
    await toast(a, "submitted");
    await a.waitForSelector("[data-testid=ts-status]:has-text('Waiting for approval')");
    check(await a.locator("[data-testid=adj-reason]").count() === 0, "submitted week is locked for the agent");
    const res = await a.goto(`${B}/admin/team`);
    check(res.status() === 404 && await a.locator("[data-testid=team-row]").count() === 0, "agents have no My team page (404)");

    // Manager: team board
    await adminLogin(m, B, mMail, PW);
    await m.goto(`${B}/admin`);
    check(await m.locator("a[href='/admin/team']").first().isVisible(), "My team is in the manager's menu");
    await m.goto(`${B}/admin/team`);
    const row = m.locator(`[data-testid=team-row]:has-text("Agent ${RUN}")`);
    check(await row.count() === 1, "the agent is on the team board");
    check(await m.locator("[data-testid=team-row]").count() === 1, "only the manager's own agents");
    await row.locator("[data-testid=team-status-select]").selectOption("break");
    await row.locator("button[type=submit]").click();
    await toast(m, "Status changed");
    check(sql(`select on_duty::text || work_status from profiles where id = '${agent}'`) === "truebreak", "the manager puts the agent on Break");
    await m.reload();
    await m.locator(`[data-testid=team-row]:has-text("Agent ${RUN}") [data-testid=team-status-select]`).selectOption("off");
    await m.locator(`[data-testid=team-row]:has-text("Agent ${RUN}") button[type=submit]`).click();
    await toast(m, "Status changed");
    check(sql(`select on_duty from profiles where id = '${agent}'`) === "f", "and off duty");

    // Manager: timesheets — send back, then approve
    await m.goto(`${B}/admin/team?tab=timesheets&week=${week}`);
    check((await text(m, "[data-testid=team-ts-row]")).includes("Waiting for approval"), "the submitted week waits for the manager");
    await m.click("[data-testid=team-ts-open]");
    await m.waitForURL(/\/admin\/team\/timesheet\//);
    await m.fill("[data-testid=ts-decision-note]", "Tuesday needs a better reason");
    await m.click("[data-testid=ts-return]");
    await toast(m, "sent back");
    check(sql(`select status from timesheets where profile_id = '${agent}'`) === "returned", "sent back with a note");

    await a.goto(`${B}/admin/account/timesheet?week=${week}`);
    check((await text(a, "[data-testid=ts-returned-note]")).includes("Tuesday needs a better reason"), "the agent sees the manager's note");
    await submit(a, "[data-testid=ts-note]");
    await toast(a, "submitted");

    await m.reload();
    await submit(m, "[data-testid=ts-decision-note]");
    await toast(m, "approved");
    check(sql(`select status from timesheets where profile_id = '${agent}'`) === "approved", "the manager approves");

    // Manager: performance
    await m.goto(`${B}/admin/team?tab=performance&from=${week}&to=${sql(`select '${week}'::date + 6`)}`);
    check((await text(m, "[data-testid=perf-row]")).includes("8 h 30 min"), "performance shows hours incl. corrections");

    // HR: all timesheets
    const h = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
    await adminLogin(h, B, OWNER.email, OWNER.password, "/hr");
    await h.goto(`${B}/hr/timesheets?week=${week}`);
    const hrRow = h.locator(`[data-testid=hr-ts-row]:has-text("Agent ${RUN}")`);
    check((await hrRow.textContent()).includes("Approved"), "HR sees the approved week");
    check((await hrRow.textContent()).includes(`Mgr ${RUN}`), "HR sees the manager");
    await hrRow.locator("a").click();
    await h.waitForURL(/\/hr\/timesheets\//);
    check((await text(h, "[data-testid=ts-total]")) === "8 h 30 min", "HR opens the week");
    check(await h.locator("[data-testid=ts-note]").count() === 0 && await h.locator("[data-testid=ts-decision-note]").count() === 0, "read only for HR");

    // Phone
    await a.setViewportSize({ width: 390, height: 844 });
    await a.goto(`${B}/admin/account/timesheet?week=${week}`);
    const over = await a.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(over <= 0, `timesheet fits a phone (${over}px)`);
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
    await a.screenshot({ path: "/tmp/ts-a.png" }).catch(() => {});
    await m.screenshot({ path: "/tmp/ts-m.png" }).catch(() => {});
  } finally {
    await browser.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(failed ? `\n${failed} failed` : `\nAll ${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
