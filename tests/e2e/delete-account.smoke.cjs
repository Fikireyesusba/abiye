/**
 * 0193: people delete their own account (Settings → Delete account); the public /delete-account page.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/delete-account.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { ensureCustomer, loginCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);

async function openPanel(p) {
  await p.goto(`${B}/account/settings`);
  await p.click("[data-testid=delete-account-open]");
}

(async () => {
  const RUN = Date.now();
  const b = await chromium.launch();
  try {
    // ---- public page (the store link)
    const pub = await (await b.newContext()).newPage();
    await pub.goto(`${B}/delete-account`);
    check((await pub.locator("[data-testid=delete-account-page]").innerText()).includes("Settings → Delete account"), "public page explains how to delete");

    // ---- money in the wallet: listed, no button
    const email = `delete.${RUN}@gmail.com`;
    const id = await ensureCustomer(email, "DeleteE2E2026x");
    sql(`update customer_accounts set wallet_balance_etb = 25 where id = '${id}'`);
    const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    p.on("dialog", (d) => d.accept());
    await loginCustomer(p, B, email, "DeleteE2E2026x");
    await openPanel(p);
    check(await p.locator("[data-blocker=wallet_balance]").count() === 1 && await p.locator("[data-testid=delete-account-confirm]").count() === 0,
      "wallet money: told to use it first, no delete button");
    sql(`update customer_accounts set wallet_balance_etb = 0 where id = '${id}'`);

    // ---- wrong password, box not ticked, then deleted (no records: the sign-in is gone)
    await openPanel(p);
    await p.fill("[data-testid=delete-account-password]", "WrongPassword1!");
    await p.check("[data-testid=delete-account-understand]");
    await p.click("[data-testid=delete-account-confirm]");
    await p.waitForSelector("[data-testid=delete-account-error]:has-text('Wrong password')");
    check(sql(`select count(*) from auth.users where id = '${id}'`) === "1", "wrong password: nothing deleted");
    await p.fill("[data-testid=delete-account-password]", "DeleteE2E2026x");
    await p.check("[data-testid=delete-account-understand]"); // the form is cleared after an error
    await p.click("[data-testid=delete-account-confirm]");
    await p.waitForURL(/\/delete-account\?done=1/, { timeout: 20000 });
    check(await p.locator("[data-testid=account-deleted]").count() === 1, "deleted: the confirmation page");
    check(sql(`select count(*) from auth.users where id = '${id}'`) === "0", "no orders or payments: the account is erased");
    await p.goto(`${B}/account/settings`);
    check(new URL(p.url()).pathname.startsWith("/account/login"), "signed out");

    // ---- with records (a wallet history): details removed, sign-in closed
    const email2 = `delete2.${RUN}@gmail.com`;
    const id2 = await ensureCustomer(email2, "DeleteE2E2026y");
    sql(`insert into wallet_ledger (user_id, amount_etb, balance_after_etb, kind, note) values ('${id2}', 10, 10, 'adjustment', 'e2e'), ('${id2}', -10, 0, 'adjustment', 'e2e')`);
    const q = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    q.on("dialog", (d) => d.accept());
    await loginCustomer(q, B, email2, "DeleteE2E2026y");
    await openPanel(q);
    await q.fill("[data-testid=delete-account-password]", "DeleteE2E2026y");
    await q.check("[data-testid=delete-account-understand]");
    await q.click("[data-testid=delete-account-confirm]");
    await q.waitForURL(/\/delete-account\?done=1/, { timeout: 20000 });
    check(sql(`select email = 'deleted-${id2}@deleted.abiye.invalid' and banned_until > now() from auth.users where id = '${id2}'`) === "t", "with records: sign-in gets a dead address and is blocked");
    check(sql(`select full_name = 'Deleted customer' and phone is null and deactivated_at is not null from customer_accounts where id = '${id2}'`) === "t", "with records: personal details removed");
    check(sql(`select count(*) from wallet_ledger where user_id = '${id2}'`) === "2", "with records: wallet history kept");
    const r = await (await b.newContext()).newPage();
    await r.goto(`${B}/account/login`);
    await r.fill("#email", email2);
    await r.fill("#password", "DeleteE2E2026y");
    await r.click("form button[type=submit]");
    await r.waitForSelector("form [role=alert]");
    check(true, "cannot sign in with the old email and password");
  } finally {
    await b.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((x) => x.startsWith("FAIL")).length;
  console.log(failed ? `${failed} FAILED` : `${results.length}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(results.join("\n")); console.error(e); process.exit(1); });
