/**
 * 0179: shared calendar in the service portal (and the HR portal): events by anyone on staff, change windows,
 * who is away; others see but cannot change someone's event.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/service-calendar.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin, hrLogin, serviceLogin } = require("./_admin.cjs");
const { ensureCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const PW = "CalendarE2E2026x";
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });
const login = serviceLogin ?? ((p, b, m, pw) => adminLogin(p, b, m, pw, "/service"));

(async () => {
  sql("delete from rate_limits where true");
  const aMail = `cal-a-${RUN}@example.com`, bMail = `cal-b-${RUN}@example.com`;
  const a = await ensureCustomer(aMail, PW), b = await ensureCustomer(bMail, PW);
  sql(`insert into profiles (id, full_name, role_id) values ('${a}', 'CalA ${RUN}', (select id from admin_roles where key = 'staff')), ('${b}', 'CalB ${RUN}', (select id from admin_roles where key = 'staff'))`);
  sql(`insert into employees (full_name, job_title, start_date, status, profile_id) values ('CalB ${RUN}', 'Agent', current_date - 30, 'active', '${b}')
    on conflict (profile_id) do update set full_name = excluded.full_name, job_title = excluded.job_title, start_date = excluded.start_date, status = excluded.status`);
  const day = sql("select to_char((now() at time zone 'Europe/Warsaw')::date + 2, 'YYYY-MM-DD')");
  const month = day.slice(0, 7);
  // A change in its window and approved leave of B.
  const chg = sql(`with t as (insert into internal_tickets (kind, category, title, body, priority, status, requester_id, record_type)
      values ('engineering', 'other', 'Upgrade database ${RUN}', 'Planned upgrade of the database.', 'normal', 'open', '${a}', 'change') returning id, number)
    insert into service_changes (ticket_id, change_type, risk, phase, planned_start, planned_end, implementation_plan, backout_plan, test_plan)
    select id, 'normal', 'moderate', 'scheduled', ('${day} 20:00'::timestamp at time zone 'Europe/Warsaw'), ('${day} 22:00'::timestamp at time zone 'Europe/Warsaw'),
      'Run the upgrade script.', 'Restore the backup.', 'Check orders work.' from t returning (select number from t)`);
  sql(`insert into hr_leave_requests (profile_id, full_name, kind, start_date, end_date, days, reason, status) values ('${b}', 'CalB ${RUN}', 'sick', '${day}', '${day}', 1, 'secret reason', 'approved')`);

  const browser = await chromium.launch();
  const ctxOf = async () => (await browser.newContext({ viewport: { width: 1440, height: 950 } })).newPage();
  const pa = await ctxOf(), pb = await ctxOf();
  for (const p of [pa, pb]) p.on("dialog", (d) => d.accept());
  try {
    await login(pa, B, aMail, PW);
    await pa.goto(`${B}/service/calendar?m=${month}&day=${day}`);
    check(await pa.locator('aside a[href="/service/calendar"]').count() === 1, "Calendar in the service menu");
    const cell = pa.locator(`[data-testid=cal-day][data-day="${day}"]`);
    check((await pa.locator("[data-testid=cal-day-list]").textContent()).includes(chg), "change window shown");
    check(await cell.locator("[data-testid=cal-chip-away]").filter({ hasText: `CalB ${RUN}` }).count() === 1, "who is away shown");
    check(!(await cell.textContent()).includes("secret"), "away without the reason");
    await pa.fill("[data-testid=cal-title]", `Release night ${RUN}`);
    await pa.selectOption("[data-testid=cal-kind]", "release");
    await pa.locator("form:has([data-testid=cal-title]) input[name=starts_at]").evaluate((el, v) => { el.value = v; }, `${day}T18:00`);
    await pa.locator("form:has([data-testid=cal-title]) input[name=ends_at]").evaluate((el, v) => { el.value = v; }, `${day}T19:30`);
    await pa.click("button:has-text('Add event')");
    await toast(pa, "Event added");
    check(sql(`select count(*) from calendar_events where title = 'Release night ${RUN}' and kind = 'release' and created_by = '${a}'`) === "1", "event saved");
    await pa.reload();
    check((await pa.locator("[data-testid=cal-day-list]").textContent()).includes(`Release night ${RUN}18:00–19:30`), "event on the day with its time (Warsaw)");
    const ev = sql(`select id from calendar_events where title = 'Release night ${RUN}'`);

    // B sees it (HR portal calendar), cannot edit it.
    await hrLogin(pb, B, bMail);
    await pb.goto(`${B}/hr/me/calendar?m=${month}&day=${day}&item=${ev}`);
    check((await pb.locator("[data-testid=cal-detail]").textContent()).includes(`Added by CalA ${RUN}`), "others see the event and who added it");
    check(await pb.locator("[data-testid=cal-edit]").count() === 0, "others cannot edit it");

    // A edits and deletes it.
    await pa.goto(`${B}/service/calendar?m=${month}&day=${day}&item=${ev}`);
    await pa.click("[data-testid=cal-edit]");
    await pa.locator("[data-testid=cal-detail] ~ details input[name=title], details input[name=title]").first().fill(`Release night moved ${RUN}`);
    await pa.click("button:has-text('Save event')");
    await toast(pa, "Event saved");
    check(sql(`select title from calendar_events where id = '${ev}'`) === `Release night moved ${RUN}`, "own event edited");
    await pa.reload();
    await pa.click("[data-testid=cal-edit]");
    await pa.click("button:has-text('Delete event')");
    await toast(pa, "Event deleted");
    check(sql(`select count(*) from calendar_events where id = '${ev}'`) === "0", "own event deleted");
    await pa.goto(`${B}/service/calendar?m=${month}`);
    await pa.click("[data-testid=cal-next]");
    await pa.waitForURL((u) => u.searchParams.get("m") !== month, { timeout: 15000 }).catch(() => {});
    check(new URL(pa.url()).searchParams.get("m") !== month, "next month");
  } catch (err) {
    check(false, `crashed: ${err.message.split("\n")[0]}`);
    await Promise.all([pa, pb].map((p, i) => p.screenshot({ path: `/tmp/cal-${i}.png` }).catch(() => {})));
  } finally {
    await browser.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
