/**
 * 0178: HR self-service in the HR portal — company news (confirm read), learning (training link + quiz + confirm),
 * leave (employee → manager → HR), my details and documents; HR pages for news, courses and leave.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/hr-self-service.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin, hrLogin } = require("./_admin.cjs");
const { ensureCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = "owner@abiye.local";
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const PW = "SelfServiceE2E2026x";
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });
const text = async (page, sel) => ((await page.locator(sel).first().textContent()) ?? "").trim();

(async () => {
  sql("delete from rate_limits where true");
  const eMail = `ss-emp-${RUN}@example.com`, mMail = `ss-mgr-${RUN}@example.com`;
  const emp = await ensureCustomer(eMail, PW), mgr = await ensureCustomer(mMail, PW);
  sql(`insert into profiles (id, full_name, role_id) values ('${mgr}', 'Mgr ${RUN}', (select id from admin_roles where key = 'manager'))`);
  sql(`insert into profiles (id, full_name, role_id) values ('${emp}', 'Emp ${RUN}', (select id from admin_roles where key = 'staff'))`);
  sql(`insert into employees (full_name, job_title, start_date, status, profile_id) values ('Emp ${RUN}', 'Agent', current_date - 30, 'active', '${emp}'), ('Mgr ${RUN}', 'Team lead', current_date - 300, 'active', '${mgr}')
    on conflict (profile_id) do update set full_name = excluded.full_name, job_title = excluded.job_title, start_date = excluded.start_date, status = excluded.status`);
  sql(`update profiles set manager_id = '${mgr}' where id = '${emp}'`);
  sql(`update auth.users set encrypted_password = extensions.crypt('${PW}', extensions.gen_salt('bf', 4)) where id = '${emp}'`);
  // A document of the employee and one of someone else (listing + ownership check).
  const doc = sql(`insert into documents (profile_id, kind, title, file_path, mime, size_bytes) values ('${emp}', 'contract', 'Contract ${RUN}', 'staff/${emp}/' || gen_random_uuid() || '.pdf', 'application/pdf', 1000) returning id`);
  const other = sql(`insert into documents (profile_id, kind, title, file_path, mime, size_bytes) values ('${mgr}', 'contract', 'Other ${RUN}', 'staff/${mgr}/' || gen_random_uuid() || '.pdf', 'application/pdf', 1000) returning id`);

  const browser = await chromium.launch();
  const ctxOf = async () => browser.newContext({ viewport: { width: 1360, height: 950 } });
  const hc = await ctxOf(), ec = await ctxOf(), mc = await ctxOf();
  const h = await hc.newPage(), e = await ec.newPage(), m = await mc.newPage();
  for (const p of [h, e, m]) p.on("dialog", (d) => d.accept());
  try {
    // One password for every portal (0190): no separate HR password anywhere.
    await adminLogin(e, B, eMail, PW);
    await e.goto(`${B}/admin/account`);
    check(await e.locator("[data-testid=hr-password]").count() === 0, "My account: no separate HR password");

    // HR: news + course
    await hrLogin(h, B, OWNER);
    await h.goto(`${B}/hr/news`);
    await h.fill("[data-testid=news-title]", `Office move ${RUN}`);
    await h.fill("[data-testid=news-body]", "We move to the new office on Monday.");
    await h.check("[data-testid=news-ack]");
    await h.click("button:has-text('Publish')");
    await toast(h, "News saved");
    await h.goto(`${B}/hr/courses`);
    await h.fill("[data-testid=course-title]", `Data protection ${RUN}`);
    await h.fill("[data-testid=course-url]", "https://example.com/training");
    await h.fill("[data-testid=course-pass]", "100");
    for (const [i, q, opts] of [[1, "May you share your password?", "Yes\nNo"], [2, "Lock the screen when you leave?", "Never\nAlways"]]) {
      await h.click("[data-testid=course-add-question]");
      await h.fill(`[data-testid=q-text-${i}]`, q);
      await h.fill(`[data-testid=q-opt-${i}]`, opts);
      await h.fill(`[data-testid=q-ok-${i}]`, "2");
    }
    await h.click("button:has-text('Create course')");
    await toast(h, "Course saved");
    const course = sql(`select id from hr_courses where title = 'Data protection ${RUN}'`);
    check(sql(`select count(*) from hr_course_questions where course_id = '${course}' and correct = 1`) === "2", "course saved with two questions");
    await h.goto(`${B}/hr/courses/${course}`);
    await h.locator(`[data-testid=assign-people] label:has-text("Emp ${RUN}") input`).check();
    await h.click("button:has-text('Assign')");
    await toast(h, "Assigned to 1 person");

    // Employee: HR portal with the same password as the admin portal → Me pages
    await hrLogin(e, B, eMail);
    await e.goto(`${B}/hr`);
    check(new URL(e.url()).pathname === "/hr/me", "employees land on their own home (/hr/me)");
    check(await e.locator('[data-testid=hr-nav] a[href="/hr/leave"]').count() === 0, "no HR pages in the employee's menu");
    check((await e.goto(`${B}/hr/leave`)).status() === 404, "employees cannot open HR pages");
    await e.goto(`${B}/hr/me`);
    const item = e.locator("[data-testid=news-item]").filter({ hasText: `Office move ${RUN}` });
    check(await item.count() === 1, "company news on the home page");
    await item.locator("button:has-text('I have read this')").click();
    await toast(e, "Thank you");
    check(sql(`select count(*) from hr_news_reads r join hr_news n on n.id = r.news_id where n.title = 'Office move ${RUN}' and r.profile_id = '${emp}'`) === "1", "read confirmed");

    // Learning
    const asg = sql(`select id from hr_course_assignments where course_id = '${course}' and profile_id = '${emp}'`);
    await e.goto(`${B}/hr/me/learning`);
    check(await e.locator("[data-testid=my-course-row]").filter({ hasText: `Data protection ${RUN}` }).count() === 1, "course in My learning");
    await e.goto(`${B}/hr/me/learning/${asg}`);
    check(await e.locator("[data-testid=course-submit]").isDisabled(), "questions locked until the training is opened");
    const popup = ec.waitForEvent("page");
    await e.click("[data-testid=course-start]");
    await (await popup).close();
    await e.waitForFunction(() => !document.querySelector("[data-testid=course-submit]")?.closest("fieldset")?.disabled);
    const qs = e.locator("[data-testid=quiz-question]");
    await qs.nth(0).locator("input[value='1']").check();
    await qs.nth(1).locator("input[value='0']").check();
    await e.check("[data-testid=course-confirm]");
    await e.click("[data-testid=course-submit]");
    await e.waitForSelector("[data-testid=course-result]");
    check((await text(e, "[data-testid=course-result]")).includes("1 of 2 right"), "a wrong answer: not passed, told the score");
    await qs.nth(1).locator("input[value='1']").check();
    await e.check("[data-testid=course-confirm]");
    await e.click("[data-testid=course-submit]");
    await e.waitForSelector("[data-testid=course-done]");
    check(sql(`select status || '/' || score || '/' || attempts from hr_course_assignments where id = '${asg}'`) === "completed/100/2", "course completed (100%, 2 attempts)");

    // Leave: employee → manager → HR
    await e.goto(`${B}/hr/me/leave`);
    const start = sql("select to_char(current_date + 14, 'YYYY-MM-DD')"), end = sql("select to_char(current_date + 18, 'YYYY-MM-DD')");
    await e.selectOption("[data-testid=leave-kind]", "holiday");
    await e.locator("input[name=start_date]").evaluate((el, v) => { el.value = v; }, start);
    await e.locator("input[name=end_date]").evaluate((el, v) => { el.value = v; }, end);
    await e.fill("[data-testid=leave-reason]", "Family visit");
    await e.click("button:has-text('Send request')");
    await toast(e, "Request sent");
    const leave = sql(`select id from hr_leave_requests where profile_id = '${emp}'`);
    check(sql(`select status || '/' || manager_id from hr_leave_requests where id = '${leave}'`) === `pending_manager/${mgr}`, "leave request goes to the manager");
    await e.reload();
    check((await text(e, "[data-testid=my-leave-status]")) === "Waiting for manager", "employee sees it waiting for the manager");

    await hrLogin(m, B, mMail);
    await m.goto(`${B}/hr/me`);
    check((await m.locator('[data-testid=hr-nav] a[href="/hr/me/leave"] span').first().textContent()) === "1", "manager: menu shows a request to approve");
    await m.goto(`${B}/hr/me/leave?tab=team`);
    await m.locator("[data-testid=team-leave-row]").filter({ hasText: `Emp ${RUN}` }).getByRole("button", { name: "Approve", exact: true }).click();
    await toast(m, "sent to HR");
    check(sql(`select status from hr_leave_requests where id = '${leave}'`) === "pending_hr", "manager approved → HR");

    await h.goto(`${B}/hr/leave`);
    await h.locator("[data-testid=hr-leave-row]").filter({ hasText: `Emp ${RUN}` }).getByRole("button", { name: "Approve", exact: true }).click();
    await toast(h, "Approved");
    check(sql(`select status from hr_leave_requests where id = '${leave}'`) === "approved", "HR approved");
    await e.goto(`${B}/hr/me/leave`);
    check((await text(e, "[data-testid=my-leave-status]")) === "Approved", "employee sees Approved");

    // My details and documents
    await e.goto(`${B}/hr/me/profile`);
    check((await text(e, "[data-testid=my-details]")).includes("Agent"), "my details shown");
    check(await e.locator("[data-testid=my-document]").filter({ hasText: `Contract ${RUN}` }).count() === 1 && await e.locator("[data-testid=my-document]").count() === 1, "only my documents listed");
    check((await e.request.get(`${B}/hr/me/documents/${other}`, { maxRedirects: 0 })).status() === 404, "someone else's document: not found");
    const own = await e.request.get(`${B}/hr/me/documents/${doc}`, { maxRedirects: 0 });
    check([302, 307, 404].includes(own.status()), `own document link answers (${own.status()}; no file in local storage)`);
  } catch (err) {
    check(false, `crashed: ${err.message.split("\n")[0]}`);
    await Promise.all([h, e, m].map((p, i) => p.screenshot({ path: `/tmp/ss-${i}.png` }).catch(() => {})));
  } finally {
    await browser.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
