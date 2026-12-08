/**
 * Screen lock: set a PIN in My account, lock with the header button (duty unchanged), nothing is reachable while locked,
 * unlock with the PIN; 5 wrong PINs sign out and set off duty. Activity is reported to the server (heartbeat).
 *   node --env-file=.env.local tests/e2e/screen-lock.smoke.cjs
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
const path = (page) => new URL(page.url()).pathname;

(async () => {
  sql("delete from rate_limits");
  const mail = `lock-${RUN}@example.com`;
  const uid = await ensureCustomer(mail, "LockE2E2026x");
  sql(`insert into profiles (id, full_name, role_id) values ('${uid}', 'Lock Person ${RUN}', (select id from admin_roles where key = 'staff'))`);
  const b = await chromium.launch();
  try {
    const s = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await adminLogin(s, B, mail, "LockE2E2026x");
    await s.mouse.move(200, 200);
    await s.waitForTimeout(1500);
    check(sql(`select last_active_at is not null from profiles where id = '${uid}'`) === "t", "activity is reported to the server");
    // no PIN yet → the lock button asks for one
    await s.click("[data-testid=lock-screen]");
    await s.waitForURL(/\/admin\/account\?pin=required/);
    check((await s.locator("[data-testid=screen-lock-pin]").innerText()).includes("Set a PIN first"), "no PIN: asked to set one first");
    const form = s.locator("[data-testid=screen-lock-pin] form");
    await form.locator("input[name=pin]").fill("1234");
    await form.locator("input[name=confirm]").fill("1234");
    await form.locator("button[type=submit]").click();
    await toast(s, "not all the same or in a row");
    check(true, "1234 refused");
    await form.locator("input[name=pin]").fill("4826");
    await form.locator("input[name=confirm]").fill("4826");
    await form.locator("button[type=submit]").click();
    await toast(s, "PIN saved");
    check(true, "PIN saved");
    sql(`update profiles set on_duty = true, on_duty_since = now() where id = '${uid}'`);
    // lock
    await s.click("[data-testid=lock-screen]");
    await s.waitForURL(/\/admin\/locked/);
    check((await s.locator("[data-testid=locked-duty]").innerText()).includes("still on duty"), "locked screen: still on duty");
    check(sql(`select on_duty from profiles where id = '${uid}'`) === "t", "locking does not change duty");
    await s.goto(`${B}/admin/orders`);
    check(path(s) === "/admin/locked", "nothing is reachable while locked");
    await s.fill("[data-testid=unlock-pin]", "1111");
    await s.click("button:has-text('Unlock')");
    await s.waitForSelector("text=4 tries left");
    check(true, "wrong PIN: 4 tries left");
    await s.fill("[data-testid=unlock-pin]", "4826");
    await s.click("button:has-text('Unlock')");
    await s.waitForURL((u) => !u.pathname.startsWith("/admin/locked"));
    check(path(s).startsWith("/admin") && path(s) !== "/admin/login", "right PIN unlocks");
    check(sql(`select on_duty from profiles where id = '${uid}'`) === "t", "still on duty after unlocking");
    // 5 wrong PINs → signed out and off duty
    await s.click("[data-testid=lock-screen]");
    await s.waitForURL(/\/admin\/locked/);
    for (let i = 0; i < 5; i++) {
      await s.fill("[data-testid=unlock-pin]", "1111");
      await s.click("button:has-text('Unlock')");
      if (i < 4) await s.waitForSelector(`text=${4 - i} ${4 - i === 1 ? "try" : "tries"} left`);
    }
    await s.waitForURL(/\/admin\/login\?reason=locked/);
    check((await s.locator("main").innerText()).includes("5 wrong PINs"), "5 wrong PINs: signed out, told why");
    check(sql(`select on_duty from profiles where id = '${uid}'`) === "f", "… and off duty");
    check(sql(`select count(*) from audit_logs where action in ('screen_pin_set','screen_locked','screen_unlocked','screen_unlock_failed') and entity_id = '${uid}'`) === "5",
      "lock events in the Activity log");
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
