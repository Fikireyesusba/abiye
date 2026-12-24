/**
 * SMS code verification (switched off until an SMS company is connected). Start the server with a local outbox so
 * "sent" codes are written to a file instead of a phone:
 *   SMS_DEV_OUTBOX=/tmp/sms-outbox.log npx next start -p 3100
 *   SMS_DEV_OUTBOX=/tmp/sms-outbox.log NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/sms-verification.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const fs = require("fs");
const { adminLogin } = require("./_admin.cjs");
const { uniquePhone } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OUTBOX = process.env.SMS_DEV_OUTBOX ?? "/tmp/sms-outbox.log";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const outbox = () => (fs.existsSync(OUTBOX) ? fs.readFileSync(OUTBOX, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const lastCode = (to) => outbox().filter((m) => m.to === to).map((m) => m.text.match(/\b(\d{6})\b/)?.[1]).pop() ?? null;
const countTo = (to) => outbox().filter((m) => m.to === to).length;

async function signup(b, local) {
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await p.goto(`${B}/account/signup`);
  await p.locator("label:has([data-testid=signup-phone])").click();
  await p.fill("#fullName", "Sms Customer");
  await p.fill("#phone", local.slice(1));
  await p.fill("#password", "Sms2026pass!");
  await p.fill("#confirm", "Sms2026pass!");
  await p.check("input[name=acceptTerms]"); await p.check("input[name=acceptPrivacy]");
  await p.click("form button[type=submit]");
  return p;
}
async function signin(page, local, password = "Sms2026pass!") {
  await page.goto(`${B}/account/login`);
  await page.fill("#email", local);
  await page.fill("#password", password);
  await page.click("form button[type=submit]");
}

(async () => {
  sql("delete from rate_limits");
  sql("update sms_settings set enabled = false, provider = 'none', test_mode = true, test_phones = '{}', signin_mode = 'new_device', on_signup = true, auto_approve = false");
  fs.rmSync(OUTBOX, { force: true });
  const off = uniquePhone();
  const tester = uniquePhone();
  const other = uniquePhone();
  const canon = (l) => `+251${l.slice(1)}`;
  const b = await chromium.launch();
  try {
    // ---- switched off: phone sign-up works as before, no code
    const a = await signup(b, off);
    await a.waitForURL((u) => u.pathname === "/", { timeout: 20000 });
    check(countTo(canon(off)) === 0, "switched off: phone sign-up goes straight in, no SMS");

    // ---- Super Admin switches it on (test mode, one tester)
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    o.on("dialog", (x) => x.accept());
    await adminLogin(o, B, OWNER.email, OWNER.password);
    await o.goto(`${B}/admin/sms-verification`);
    check(await o.locator("[data-testid=sms-status][data-on=false]").count() === 1, "admin page: SMS verification is OFF");
    check(await o.locator("[data-testid=sms-provider-afromessage]").count() === 1, "admin page lists the SMS companies");
    await o.click("[data-testid=edit-unlock]");
    await o.selectOption("[data-testid=sms-provider]", "afromessage");
    await o.fill("[data-testid=sms-testers]", tester);
    await o.selectOption("[data-testid=sms-enabled]", "on");
    await o.click("button:has-text('Save SMS verification')");
    await o.waitForSelector("[data-testid=sms-status][data-on=true]", { timeout: 15000 });
    check(sql("select enabled and provider = 'afromessage' and test_mode and test_phones = array['" + canon(tester) + "'] from sms_settings") === "t",
      "switched on in test mode for one tester; saved");
    check(sql("select count(*) > 0 from audit_logs where action like '%sms%'") === "t", "the change is in the Activity log");

    // ---- a non-tester still signs up without a code
    const n = await signup(b, other);
    await n.waitForURL((u) => u.pathname === "/", { timeout: 20000 });
    check(countTo(canon(other)) === 0, "test mode: other customers get no code");

    // ---- tester sign-up needs the code
    const s = await signup(b, tester);
    await s.waitForURL(/\/account\/verify/, { timeout: 20000 });
    check(countTo(canon(tester)) === 1 && await s.locator("[data-testid=sms-verify][data-purpose=signup]").count() === 1, "tester sign-up: a code is sent and asked for");
    check(!(await s.content()).includes(tester.slice(3, 8)), "the number is masked on the page");
    const code = lastCode(canon(tester));
    const wrong = code === "000000" ? "111111" : "000000";
    await s.fill("[data-testid=sms-code]", wrong);
    await s.click("[data-testid=sms-submit]");
    await s.waitForSelector("[data-testid=sms-error]");
    check((await s.locator("[data-testid=sms-error]").innerText()).includes("4"), "wrong code: refused, tries left shown");
    check(await s.locator("[data-testid=sms-resend]").isDisabled(), "a new code can be asked for only after a minute");
    await s.fill("[data-testid=sms-code]", code ?? "");
    await s.click("[data-testid=sms-submit]");
    await s.waitForURL((u) => u.pathname === "/", { timeout: 20000 });
    const uid = sql(`select id from customer_accounts where phone = '${canon(tester)}'`);
    check(sql(`select phone_verified_at is not null from customer_accounts where id = '${uid}'`) === "t", "right code: signed in, the phone is marked verified");
    check(sql(`select count(*) from customer_trusted_devices where user_id = '${uid}'`) === "1", "this phone/browser is remembered");

    // ---- approvals page shows the verified phone
    await o.goto(`${B}/admin/approvals`);
    check(await o.locator("[data-testid=pending-account]:has([data-testid=phone-verified])").count() >= 1, "approvals: “phone verified by SMS ✓”");

    // ---- sign in again on the same device: no code; on a new device: code
    await s.context().clearCookies({ name: /^sb-/ });
    const before = countTo(canon(tester));
    await signin(s, tester);
    await s.waitForURL((u) => !u.pathname.startsWith("/account/login"), { timeout: 20000 });
    check(countTo(canon(tester)) === before && !s.url().includes("/account/verify"), "remembered device: no code at sign-in");
    const d = await (await b.newContext()).newPage();
    await signin(d, tester);
    await d.waitForURL(/\/account\/verify/, { timeout: 20000 });
    check(countTo(canon(tester)) === before + 1, "new device: a code is sent");
    await d.fill("[data-testid=sms-code]", lastCode(canon(tester)) ?? "");
    await d.uncheck("[data-testid=sms-remember]");
    await d.click("[data-testid=sms-submit]");
    await d.waitForURL((u) => u.pathname === "/", { timeout: 20000 });
    check(sql(`select count(*) from customer_trusted_devices where user_id = '${uid}'`) === "1", "signed in; not remembered when unticked");
    // wrong password never sends a code
    const w = await (await b.newContext()).newPage();
    const c0 = countTo(canon(tester));
    await signin(w, tester, "WrongPass2026!");
    await w.waitForSelector("form [role=alert]");
    check(countTo(canon(tester)) === c0, "wrong password: no SMS sent");

    // ---- lock after 5 wrong codes
    const l = await (await b.newContext()).newPage();
    await signin(l, tester);
    await l.waitForURL(/\/account\/verify/, { timeout: 20000 });
    const good = lastCode(canon(tester));
    const bad = good === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) {
      await l.fill("[data-testid=sms-code]", bad);
      await l.click("[data-testid=sms-submit]");
      await l.waitForSelector("[data-testid=sms-error]");
      await l.waitForTimeout(300);
    }
    await l.fill("[data-testid=sms-code]", good ?? "");
    await l.click("[data-testid=sms-submit]");
    await l.waitForTimeout(1500);
    check(l.url().includes("/account/verify") || l.url().includes("/account/login"), "after 5 wrong codes even the right code is refused");

    // ---- every sign-in mode
    sql("update sms_settings set signin_mode = 'every'");
    sql(`delete from sms_codes where phone = '${canon(tester)}'`); // the 3-codes-per-10-minutes limit
    await s.context().clearCookies({ name: /^sb-/ });
    const before2 = countTo(canon(tester));
    await signin(s, tester);
    await s.waitForURL(/\/account\/verify/, { timeout: 20000 });
    check(countTo(canon(tester)) === before2 + 1, "“every sign-in” mode: remembered devices still get a code");
    sql("update sms_settings set signin_mode = 'new_device'");

    // ---- forgot password → code → choose a new password
    sql("delete from rate_limits");
    sql(`delete from sms_codes where phone = '${canon(tester)}'`);
    const f = await (await b.newContext()).newPage();
    await f.goto(`${B}/account/forgot-password`);
    await f.fill("#email", tester);
    await f.click("form button[type=submit]");
    await f.waitForURL(/\/account\/verify/, { timeout: 20000 });
    check(await f.locator("[data-testid=sms-verify][data-purpose=reset]").count() === 1 && await f.locator("[data-testid=sms-remember]").count() === 0,
      "forgot password: a code is sent (no remember option)");
    await f.fill("[data-testid=sms-code]", lastCode(canon(tester)) ?? "");
    await f.click("[data-testid=sms-submit]");
    await f.waitForURL(/\/account\/reset-password/, { timeout: 20000 });
    await f.fill("#password", "NewSms2026pass!");
    await f.fill("#confirm", "NewSms2026pass!");
    await f.click("form button[type=submit]");
    await f.waitForURL(/passwordChanged=1/, { timeout: 15000 });
    check(true, "right code → new password saved");
    // non-tester forgot password: still “contact us”
    const g = await (await b.newContext()).newPage();
    await g.goto(`${B}/account/forgot-password`);
    await g.fill("#email", other);
    await g.click("form button[type=submit]");
    await g.waitForSelector("[data-testid=phone-reset]");
    check(countTo(canon(other)) === 0, "non-tester forgot password: contact us, no code");

    // ---- the verify page without a code challenge sends you to sign in
    const v = await (await b.newContext()).newPage();
    await v.goto(`${B}/account/verify`);
    check(v.url().includes("/account/login"), "verify page without a code → sign in");
  } catch (err) {
    check(false, `crashed: ${err.message.split("\n")[0]}`);
  } finally {
    sql("update sms_settings set enabled = false, provider = 'none', test_mode = true, test_phones = '{}', signin_mode = 'new_device'");
    await b.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
