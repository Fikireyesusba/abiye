/**
 * All employees + work email sign-in (0184): the admin "All employees" list has only account controls; a new account
 * with the work email of an HR record is linked to it; the Super Admin changes a sign-in email (also to the HR work
 * email in one click) and the person signs in with it; HR owns departments, the work email (read only once linked)
 * and personal details.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/staff-teams.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { activateAccount, adminLogin, hrLogin } = require("./_admin.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });
const submitIn = async (page, form) => {
  const unlock = form.locator("[data-testid=edit-unlock]");
  if (await unlock.count()) await unlock.first().click();
  await form.locator("button[type=submit]").first().click();
};

(async () => {
  sql("delete from rate_limits where true");
  const work = `selam.${RUN}@abiye.site`;
  // HR started onboarding with the work email before the account exists.
  const emp = sql(`insert into employees (full_name, work_email, job_title, start_date) values ('Selam Work ${RUN}', '${work}', 'Support agent', current_date) returning id`);
  const b = await chromium.launch();
  let uid = "";
  try {
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    o.on("dialog", (d) => d.accept());
    await adminLogin(o, B, OWNER.email, OWNER.password);

    // ---- All employees: account controls only
    await o.goto(`${B}/admin/staff`);
    check((await o.locator("h1").first().innerText()).includes("All employees"), "Staff is now called All employees");
    check(await o.locator("nav a:has-text('All employees')").count() >= 1, "menu item renamed");
    check(await o.locator("[data-team-card]").count() === 0 && await o.locator("[data-testid=manager-select]").count() === 0
      && await o.locator("button:has-text('Delete')").count() === 0 && await o.locator("nav a:has-text('Personal details')").count() === 0,
      "no departments, managers, personal details or Delete here (moved to the HR portal)");
    const heads = (await o.locator("thead").first().innerText()).toLowerCase();
    check(["access", "sign-in", "password", "two-step"].every((h) => heads.includes(h)), "columns: access, sign-in lock, password, two-step login");

    // ---- new account with the work email: linked to the HR record
    await o.goto(`${B}/admin/staff?tab=add`);
    const add = o.locator("form:has(input[name=fullName])");
    await add.locator("input[name=fullName]").fill(`Selam Work ${RUN}`);
    await add.locator("input[name=email]").fill(work);
    const since = Date.now();
    await submitIn(o, add);
    await o.waitForSelector(`[role=status]:has-text("${work}")`);
    const pw = await activateAccount(o, B, work, `Selam${RUN}Pw!x`, since);
    uid = sql(`select id from auth.users where email = '${work}'`);
    check(uid.length === 36, "account created with a work-domain email (not only Gmail)");
    check(sql(`select profile_id from employees where id = '${emp}'`) === uid, "same work email: linked to the HR record at once");

    // ---- Super Admin changes the sign-in email; the HR work email follows; they sign in with it
    const work2 = `selam.w.${RUN}@abiye.site`;
    await o.goto(`${B}/admin/staff/${uid}`);
    check((await o.locator("[data-testid=account-email]").innerText()).includes(work), "account page shows the sign-in email");
    check(await o.locator("[data-testid=hr-form]").count() === 0, "no HR details on the account page");
    const form = o.locator("form:has([data-testid=change-email-input])");
    if (await form.locator("[data-testid=edit-unlock]").count()) await form.locator("[data-testid=edit-unlock]").click();
    await o.fill("[data-testid=change-email-input]", work2);
    await form.locator("button:has-text('Change sign-in email')").click();
    await toast(o, "Sign-in email changed");
    check(sql(`select email from auth.users where id = '${uid}'`) === work2, "sign-in email changed");
    check(sql(`select work_email from employees where id = '${emp}'`) === work2, "HR work email follows");
    check(sql(`select count(*) from audit_logs where action = 'staff_email_changed' and entity_id = '${uid}'`) === "1", "recorded in the Activity log");
    const s = await (await b.newContext()).newPage();
    await adminLogin(s, B, work2, pw);
    check(!s.url().includes("/admin/login"), "they sign in with the new work email");
    await s.close();

    // ---- HR work email differs (entered before 0184): one click makes it the sign-in email
    const work3 = `s.work.${RUN}@abiye.site`;
    sql(`alter table employees disable trigger employees_work_email_lock; update employees set work_email = '${work3}' where id = '${emp}'; alter table employees enable trigger employees_work_email_lock;`);
    await o.goto(`${B}/admin/staff`);
    const row = o.locator(`tr[data-employee="${uid}"]`);
    check((await row.locator("[data-testid=work-email-differs]").innerText()).includes(work3), "All employees flags a different HR work email");
    await submitIn(o, row.locator("form:has(button:has-text('Make it the sign-in email'))"));
    await toast(o, "Sign-in email changed");
    check(sql(`select email from auth.users where id = '${uid}'`) === work3, "the HR work email is now the sign-in email");

    // ---- HR portal: work email read only, personal details, departments
    const h = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    h.on("dialog", (d) => d.accept());
    await hrLogin(h, B, OWNER.email);
    await h.goto(`${B}/hr/employees/${emp}`);
    check(await h.locator("[data-testid=hr-work-email]").getAttribute("readonly") !== null, "HR: the work email of a linked employee is read only");
    check(await h.locator("[data-testid=hr-form]").count() === 0 && await h.locator("[data-testid=employee-documents] input[name=file]").count() === 1,
      "HR: no separate HR details form; documents are on the employee page");
    const pd = h.locator("form:has([data-testid=hr-sex])");
    if (await pd.locator("[data-testid=edit-unlock]").count()) await pd.locator("[data-testid=edit-unlock]").click();
    await pd.locator("[data-testid=hr-sex]").selectOption("female");
    await pd.locator("button[type=submit]").click();
    await toast(h, "Personal details saved");
    check(sql(`select sex from profiles where id = '${uid}'`) === "female", "HR: personal details saved to the account");

    const dept = `Customer care ${RUN}`;
    await h.goto(`${B}/hr/departments`);
    check(await h.locator("[data-dept-card]").count() >= 2 && await h.locator('[data-dept-card="Courier"]').count() === 0, "HR: departments (no courier / shop teams)");
    await h.fill("[data-testid=new-dept-name]", dept);
    await h.click("button:has-text('Add department')");
    await toast(h, "Department added");
    const tid = sql(`select id from staff_teams where name = '${dept}'`);
    check(!!tid, "HR adds a department");
    await h.goto(`${B}/hr/employees/${emp}`);
    const ef = h.locator("form:has([data-testid=hr-team])");
    if (await ef.locator("[data-testid=edit-unlock]").count()) await ef.locator("[data-testid=edit-unlock]").click();
    await h.locator("[data-testid=hr-team]").selectOption(tid);
    await h.fill("[data-testid=hr-name]", `Selam W. ${RUN}`);
    await h.fill("[data-testid=hr-emergency-name]", "Almaz Kebede");
    await h.fill("[data-testid=hr-emergency-phone]", "+251911223344");
    await ef.locator("button:has-text('Save changes')").click();
    await toast(h, "Saved");
    check(sql(`select team_id || '|' || full_name from profiles where id = '${uid}'`) === `${tid}|Selam W. ${RUN}`, "HR department and name reach the account");
    check(sql(`select work_email from employees where id = '${emp}'`) === work3, "saving in HR keeps the sign-in email");
    check(sql(`select emergency_name || ' ' || emergency_phone from employees where id = '${emp}'`) === "Almaz Kebede +251911223344", "emergency contact saved with the details");
    await h.reload();
    check((await h.locator("main").innerText()).includes("Almaz Kebede · +251911223344"), "emergency contact shown on the profile");
    await h.goto(`${B}/hr/departments?team=${tid}`);
    check(await h.locator(`[data-department="${dept}"] a:has-text("Selam W. ${RUN}")`).count() === 1, "the department lists its people");
    await h.click("button:has-text('Remove department')");
    await toast(h, "Department removed");
    check(sql(`select count(*) from staff_teams where id = ${tid}`) === "0", "HR removes a department");
  } catch (err) {
    check(false, `crashed: ${err.message.split("\n")[0]}`);
  } finally {
    await b.close();
    if (uid) sql(`update profiles set is_active = false where id = '${uid}'`);
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
