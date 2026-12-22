/**
 * On / off duty: header switch for every employee; a paid order waits while nobody is on duty, is given to the staff
 * member as soon as they go on duty, and new paid orders are given automatically; signing out ends the duty.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/staff-duty.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin } = require("./_admin.cjs");
const { ensureCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });

function paidOrder(customerId) {
  const key = sql("select gen_random_uuid()");
  sql(`set role service_role; select public.create_order_for_user('${customerId}', jsonb_build_object('idempotency_key','${key}',
    'access_token_hash',encode(sha256('a${key}'::bytea),'hex'),'tracking_code_hash',encode(sha256('b${key}'::bytea),'hex'),
    'customer',jsonb_build_object('full_name','Duty Buyer','phone','+251911223399'),'fulfillment',jsonb_build_object('method','pickup'),
    'items',jsonb_build_array(jsonb_build_object('type','product','product_id','20000000-0000-0000-0000-000000000007','quantity',1))))`);
  const id = sql(`select id from orders where idempotency_key = '${key}'`);
  sql(`update orders set status = 'confirmed', payment_status = 'verified', payment_verified_at = now() where id = '${id}'`);
  return id;
}

(async () => {
  sql("delete from rate_limits; update profiles set on_duty = false where on_duty");
  const mail = `duty-${RUN}@example.com`;
  const uid = await ensureCustomer(mail, "DutyE2E2026x");
  sql(`insert into profiles (id, full_name, role_id) values ('${uid}', 'Duty Person ${RUN}', (select id from admin_roles where key = 'staff'))`);
  const buyer = await ensureCustomer(`dutybuyer-${RUN}@example.com`, "DutyBuyer2026x");
  const b = await chromium.launch();
  try {
    const waiting = paidOrder(buyer);
    check(sql(`select coalesce(assigned_to::text, 'none') from orders where id = '${waiting}'`) === "none", "nobody on duty: the paid order waits");
    const s = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await adminLogin(s, B, mail, "DutyE2E2026x");
    const t = s.locator("[data-testid=duty-toggle]");
    check((await t.innerText()).includes("Off duty"), "header shows the Off duty switch");
    await t.click();
    check(await s.locator("[data-testid=duty-menu] [data-testid^=work-status-]").count() === 6, "duty menu: Available, Break, Meeting, Lunch, Off duty, Log out");
    await s.click("[data-testid=work-status-available]");
    await toast(s, "You are on duty");
    check(sql(`select on_duty from profiles where id = '${uid}'`) === "t" && sql(`select assigned_to from orders where id = '${waiting}'`) === uid,
      "going on duty: the waiting order is given to them");
    const next = paidOrder(buyer);
    check(sql(`select assigned_to from orders where id = '${next}'`) === uid, "a new paid order is given automatically");
    await s.reload();
    check((await s.locator("[data-testid=duty-toggle]").innerText()).includes("On duty"), "the switch stays On after reloading");
    // Working hours: Break → not given new work; the period is logged; back to Available
    await s.click("[data-testid=duty-toggle]");
    await s.click("[data-testid=work-status-break]");
    await toast(s, "Status: Break");
    await s.waitForSelector("[data-testid=duty-toggle][data-status=break]");
    const onBreak = paidOrder(buyer);
    check(sql(`select coalesce(assigned_to::text, 'none') from orders where id = '${onBreak}'`) === "none", "on a break: new orders are not given to them");
    check(sql(`select string_agg(status, ',' order by id) from staff_work_log where profile_id = '${uid}'`) === "on_duty,break", "log: on duty, then break");
    check(sql(`select count(*) from notifications_outbox where event_type = 'admin_action' and payload->>'entity_type' = 'profiles' and payload->>'action' = 'update' and payload->>'subject_user_id' = (select member_id from customer_accounts where id = '${uid}')`) === "0",
      "duty and status changes send no security-group alert");
    await s.click("[data-testid=duty-toggle]");
    await s.click("[data-testid=work-status-available]");
    await toast(s, "You are on duty");
    check(sql(`select assigned_to from orders where id = '${onBreak}'`) === uid, "back to Available: the order that waited is given to them");
    await s.click("[data-testid=duty-toggle]");
    await s.click("[data-testid=duty-my-hours]");
    await s.waitForURL(/\/admin\/account\/hours/);
    check(await s.locator("[data-testid=hours-period]").count() === 0 && await s.locator("[data-testid=hours-day]").count() === 1, "My working hours: one day line, no list of every status change");
    check(/^\d+:\d\d:\d\d$/.test(await s.locator("[data-testid=shift-time]").innerText()), "top bar: shift timer while on duty");
    check(await s.locator("[data-testid=hours-excel]").count() === 0, "staff: no Excel download");
    await s.click("[data-testid=duty-toggle]"); // Log out lives in the status menu
    await s.click("[data-testid=work-status-logout]");
    await s.waitForURL(/\/admin\/login/);
    check(sql(`select on_duty from profiles where id = '${uid}'`) === "f", "signing out ends the duty");
    const later = paidOrder(buyer);
    check(sql(`select coalesce(assigned_to::text, 'none') from orders where id = '${later}'`) === "none", "off duty: new orders wait again");
    // Duty board (permission staff.duty_manage): the Super Admin switches the employee on duty
    const o = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    o.on("dialog", (d) => d.accept());
    await adminLogin(o, B, "owner@abiye.local", process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026");
    await o.goto(`${B}/admin/duty`);
    const mid = sql(`select member_id from customer_accounts where id = '${uid}'`);
    const row = o.locator(`[data-testid="duty-${mid}"]`);
    check((await row.innerText()).includes("Off duty"), "Duty board lists the employee as off duty");
    await row.locator("button:has-text('Set on duty')").click();
    await toast(o, "Now on duty");
    check(sql(`select on_duty from profiles where id = '${uid}'`) === "t" && sql(`select assigned_to from orders where id = '${later}'`) === uid,
      "set on duty from the board: the waiting order is given to them");
    // Working hours tab: filters + Excel (Super Admin)
    await o.goto(`${B}/admin/duty?tab=hours`);
    await o.selectOption("[data-testid=hours-person]", uid);
    await o.selectOption("[data-testid=hours-status]", "break");
    await o.click("[data-testid=hours-apply]");
    await o.waitForURL(/status=break/);
    check(await o.locator("[data-testid=hours-period]").count() === 1, "Working hours: filtered by person and Break");
    const [dl] = await Promise.all([o.waitForEvent("download"), o.click("[data-testid=hours-excel]")]);
    check(/working-hours-.*\.xlsx$/.test(dl.suggestedFilename()), "Working hours Excel downloads");
    {
      const ExcelJS = require("exceljs");
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(await dl.path());
      const per = wb.getWorksheet("Per day"), all = wb.getWorksheet("Every status change");
      check(per && all && per.rowCount === 2 && all.getRow(2).getCell(6).value === "Break", "Excel: per-day sheet and every status change (filtered)");
    }
    await o.goto(`${B}/admin/duty?tab=couriers`);
    check(await o.locator("h1:has-text('Duty board')").count() === 1, "couriers tab opens");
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
