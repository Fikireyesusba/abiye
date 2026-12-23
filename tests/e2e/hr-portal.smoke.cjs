/**
 * 0174: HR portal (/hr; hr.abiye.site in production) — people dashboard, onboarding with an Engineering ticket, photo,
 * linking the sign-in account, maternity leave (access off) and return (access on), termination (offboarding ticket,
 * access off), org chart, and the Super Admin's ticket templates in the admin portal.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/hr-portal.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin, hrLogin, edit } = require("./_admin.cjs");
const { ensureCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const iso = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
const dmy = (d) => iso(d).split("-").reverse().join(".");
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });
const submit = (page, field) => page.click(`form:has(${field}) button[type=submit]`);
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

(async () => {
  sql("delete from rate_limits where true");
  // A staff account the new employee will be linked to.
  const email = `hr-new-${RUN}@example.com`;
  const uid = await ensureCustomer(email, "HrPortalE2E2026x");
  sql(`insert into profiles (id, full_name, role_id) select '${uid}', 'Hr New ${RUN}', id from admin_roles where key = 'staff' on conflict (id) do nothing`);
  const mid = sql(`select member_id from customer_accounts where id = '${uid}'`);
  const name = `Selam Hr${RUN}`;

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  page.on("dialog", (d) => d.accept());
  try {
    await hrLogin(page, B, OWNER.email);
    await page.goto(`${B}/hr`);
    check(await page.locator("[data-testid=hr-brand]").isVisible(), "HR portal opens with its own header (no admin menu)");
    check(await page.locator("aside").count() === 0, "no admin sidebar in the HR portal");
    check(await page.locator("[data-testid=hr-stats]").isVisible(), "headcount cards shown");
    check(await page.locator("[data-testid=hr-person]").count() > 0, "existing staff are listed as employees");

    // Onboarding
    await page.click("[data-testid=hr-onboard]");
    await page.waitForURL(/\/hr\/employees\/new/);
    await page.fill("[data-testid=hr-name]", name);
    await page.fill("[data-testid=hr-title]", "Customer support agent");
    await page.selectOption("[data-testid=hr-level]", "L2");
    await page.selectOption("[data-testid=hr-team]", { index: 1 });
    await page.selectOption("[data-testid=hr-type]", "temporary");
    await page.fill("[data-testid=hr-start]", dmy(7));
    await page.fill("[data-testid=hr-schedule]", "Mon–Fri 08:30–17:30");
    await page.fill("[data-testid=hr-hours]", "40");
    await page.fill("[data-testid=hr-work-email]", `selam-${RUN}@abiye.test`);
    await page.fill("[data-testid=hr-linkedin]", "https://www.linkedin.com/in/selam-test");
    await page.fill("[data-testid=hr-about]", "Loves helping customers.");
    await submit(page, "[data-testid=hr-name]");
    await toast(page, "end date");
    check(true, "temporary employment without an end date is refused");
    await page.fill("[data-testid=hr-end]", dmy(180));
    await submit(page, "[data-testid=hr-name]");
    await page.waitForURL(/\/hr\/employees\/[0-9a-f-]{36}/, { timeout: 20000 });
    const empId = page.url().match(/employees\/([0-9a-f-]{36})/)[1];
    check(await page.locator("[data-testid=hr-added]").isVisible(), "onboarding started message");
    check((await page.locator("[data-testid=hr-status]").textContent()).includes("Onboarding"), "status is Onboarding before the start date");
    check(await page.locator("[data-testid=hr-linkedin-link]").getAttribute("href") === "https://www.linkedin.com/in/selam-test", "LinkedIn link on the profile");
    check((await page.locator("[data-testid=hr-about-text]").textContent()).includes("Loves helping"), "About shown");
    const onb = sql(`select count(*) from internal_tickets where kind = 'engineering' and category = 'onboarding' and title like 'Onboarding: ${name} starts%' and body like '%Customer support agent (L2)%'`);
    check(onb === "1", "an onboarding ticket for Engineering was created with the employee's details");
    check(await page.locator("[data-testid=hr-ticket]").first().isVisible(), "the ticket number is shown in the history");

    // Photo
    await page.setInputFiles("[data-testid=hr-photo-file]", { name: "me.png", mimeType: "image/png", buffer: PNG });
    await submit(page, "[data-testid=hr-photo-file]");
    await toast(page, "Photo saved");
    await page.waitForSelector("[data-testid=hr-profile] [data-testid=hr-photo]");
    check(true, "profile picture uploaded and shown");

    // Link the sign-in account
    await page.fill("[data-testid=hr-link-member]", mid);
    await submit(page, "[data-testid=hr-link-member]");
    await toast(page, "Sign-in account linked");
    check(await page.waitForSelector(`[data-testid=hr-access]:has-text("User ID ${mid} · access on")`, { timeout: 10000 }).then(() => true, () => false), "sign-in account linked by User ID");

    // Edit details (locked until Edit)
    await edit(page, "[data-testid=hr-title]");
    await page.fill(`form:has([data-testid=hr-title]) [data-testid=hr-title]`, "Senior support agent");
    await submit(page, "[data-testid=hr-title]");
    await toast(page, "Saved");
    check(sql(`select job_title from employees where id = '${empId}'`) === "Senior support agent", "details edited");

    // Maternity leave from today → access off
    sql(`update employees set start_date = current_date - 1, status = 'active' where id = '${empId}'`);
    await page.reload();
    await page.selectOption("[data-testid=hr-leave-kind]", "maternity");
    await page.fill("[data-testid=hr-leave-until]", dmy(90));
    await submit(page, "[data-testid=hr-leave-kind]");
    await toast(page, "Leave saved");
    await page.reload();
    check((await page.locator("[data-testid=hr-status]").textContent()).includes("On leave"), "status On leave");
    check(sql(`select is_active from profiles where id = '${uid}'`) === "f", "maternity leave switches the sign-in account off");
    check(sql(`select count(*) from internal_tickets where title like 'Leave: ${name}%maternity%'`) === "1", "leave ticket for Engineering");

    // Back from leave → access on
    await submit(page, "#rt-note");
    await toast(page, "Welcome back");
    check(sql(`select is_active from profiles where id = '${uid}'`) === "t", "back from leave switches the account on again");

    // Termination today → offboarding ticket + access off
    await page.reload();
    await page.selectOption("[data-testid=hr-term-kind]", "resignation");
    await submit(page, "[data-testid=hr-term-kind]");
    await toast(page, "Termination saved");
    check(sql(`select count(*) from internal_tickets where category = 'offboarding' and title like 'Offboarding: ${name}%'`) === "1", "termination creates the offboarding ticket");
    check(sql(`select is_active from profiles where id = '${uid}'`) === "f", "termination with today's date switches access off");
    check(sql(`select count(*) from auth.sessions where user_id = '${uid}'`) === "0", "their sessions are ended");
    await page.reload();
    check((await page.locator("[data-testid=hr-status]").textContent()).includes("Left"), "status Left");
    check(await page.locator("[data-testid=hr-history] li").count() >= 6, "history lists every step");

    // Lists, search, org chart
    await page.goto(`${B}/hr?tab=leaving`);
    await page.waitForSelector("[data-testid=list-tools][data-ready]", { state: "attached" });
    await page.fill("[data-testid=list-tools] input[type=search]", `Selam`);
    await page.waitForTimeout(300);
    check(await page.locator(`[data-testid=hr-person]:visible:has-text("${name}")`).count() === 1, "Leaving tab (last day today) + search finds the employee");
    await page.goto(`${B}/hr/org`);
    check(await page.locator("[data-testid=org-node]").count() > 0, "org chart shows people");

    // Phone width
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${B}/hr/employees/${empId}`);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(over <= 0, `no horizontal scroll on a phone (${over}px)`);
    await page.setViewportSize({ width: 1360, height: 900 });

    // Super Admin: templates in the admin portal (the admin password: the HR session does not open it)
    await page.goto(`${B}/admin`);
    check(new URL(page.url()).pathname === "/hr", "an HR session is sent back to the HR portal");
    await adminLogin(page, B, OWNER.email, OWNER.password);
    await page.goto(`${B}/admin/hr-portal`);
    check(await page.locator("[data-testid=hr-template-onboarding]").isVisible(), "Super Admin sees the HR ticket templates");
    await edit(page, "[data-testid=hr-template-body-return]");
    await page.fill("[data-testid=hr-template-body-return]", `Give back the tools of {name} (${RUN}).`);
    await submit(page, "[data-testid=hr-template-body-return]");
    await toast(page, "Template saved");
    check(sql("select body from hr_ticket_templates where key = 'return'") === `Give back the tools of {name} (${RUN}).`, "template saved");
    check(await page.locator("a[href='/hr']").count() > 0 || await page.locator("[data-testid=hr-portal-url]").count() > 0, "link to the HR portal");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
    await page.screenshot({ path: "/tmp/hr-portal-fail.png" }).catch(() => {});
  } finally {
    await browser.close();
    sql(`update hr_ticket_templates set body = E'{name} ({employee_no}, User ID {user_id}) is back from {leave_kind} leave. The sign-in account is on again. Please give back access to the other tools.' where key = 'return'`);
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(failed ? `\n${failed} failed` : `\nAll ${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
