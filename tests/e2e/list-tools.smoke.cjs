/**
 * Admin list tools: every list has a search box that matches the START of words, a From / To date filter when
 * the rows show dates, and dropdowns for columns such as Status (and for card lists such as Account approvals).
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/list-tools.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin } = require("./_admin.cjs");
const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const ready = (p) => p.waitForSelector("[data-testid=list-tools][data-ready]", { state: "attached" });
(async () => {
  execSync(`psql -q "${DB}" -c "delete from rate_limits where true"`);
  const b = await chromium.launch();
  try {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = []; p.on("pageerror", (e) => errors.push(e.message));
    await adminLogin(p, B, OWNER.email, OWNER.password);

    // ---- Empty list: the search box is still there
    await p.goto(`${B}/admin/payments`);
    await ready(p);
    check(await p.locator("[data-testid=list-tools] input[type=search]").count() === 1, "Payments → To verify: search box shown even with nothing to verify");

    // ---- Orders: search by the start of words, not the middle
    await p.goto(`${B}/admin/orders`);
    await ready(p);
    const rows = p.locator("main tbody tr");
    const total = await rows.count();
    const num = (await rows.first().locator("td").first().innerText()).split("\n")[0].trim();
    check(total > 1 && !!num, `orders listed (${total})`);
    const tail = num.split("-").pop();
    await p.fill("[data-testid=list-tools] input[type=search]", num.slice(0, 6).toLowerCase());
    check(await p.locator("main tbody tr:visible").count() >= 1, `"${num.slice(0, 6)}" (start of the order number) finds orders`);
    await p.fill("[data-testid=list-tools] input[type=search]", tail);
    check(await p.locator(`main tbody tr:visible:has-text("${num}")`).count() === 1, `"${tail}" (start of a part of ${num}) finds it`);
    const middle = num.replace(/[^A-Za-z]/g, "").slice(1, 3);
    await p.fill("[data-testid=list-tools] input[type=search]", middle);
    const midShown = await p.locator("main tbody tr:visible").count();
    check(midShown < total, `"${middle}" (middle of a word) does not match every row (${midShown} of ${total})`);
    check((await p.locator("[data-testid=list-count]").innerText()).includes(`of ${total} shown`), "count of shown rows");
    await p.click("[data-testid=list-clear]");
    check(await p.locator("main tbody tr:visible").count() === total, "Clear shows every row again");

    // ---- Status dropdown
    const status = p.locator("[data-testid=list-tools] select[aria-label=Status]");
    check(await status.count() === 1, "Orders: Status filter");
    const opts = await status.locator("option").evaluateAll((o) => o.map((x) => x.value).filter(Boolean));
    await status.selectOption(opts[0]);
    const vis = await p.locator("main tbody tr:visible").count();
    check(vis >= 1 && vis <= total, `Status = ${opts[0]}: ${vis} of ${total}`);
    const cells = await p.locator("main tbody tr:visible").evaluateAll((rs, v) => rs.every((r) => (r.textContent ?? "").includes(v)), opts[0]);
    check(cells, "every row shown has that status");
    await p.click("[data-testid=list-clear]");

    // ---- Date filter
    check(await p.locator("[data-testid=list-dates]").count() === 1, "Orders: From / To date filter");
    await p.fill("[data-testid=list-dates] input[aria-label='From date']", "01.01.2099");
    await p.locator("[data-testid=list-dates] input[aria-label='From date']").press("Tab");
    check(await p.locator("main tbody tr:visible").count() === 0, "From 01.01.2099: no orders");
    await p.fill("[data-testid=list-dates] input[aria-label='From date']", "01.01.2000");
    await p.locator("[data-testid=list-dates] input[aria-label='From date']").press("Tab");
    check(await p.locator("main tbody tr:visible").count() === total, "From 01.01.2000: every order");
    await p.click("[data-testid=list-clear]");

    // ---- Account approvals (cards): search, filters and dates
    await p.goto(`${B}/admin/approvals`);
    await ready(p);
    const cards = p.locator("[data-testid=pending-account]");
    const n = await cards.count();
    check(await p.locator("[data-testid=list-tools] input[type=search]").count() === 1, "Account approvals: search box");
    if (n > 0) {
      check(await p.locator("[data-testid=list-tools] select[aria-label='Signed up with']").count() === 1, "Account approvals: Signed up with filter");
      check(await p.locator("[data-testid=list-dates]").count() === 1, "Account approvals: sign-up date filter");
      const id = (await cards.first().locator(".font-mono").first().innerText()).trim();
      await p.fill("[data-testid=list-tools] input[type=search]", id.slice(0, 4));
      check(await p.locator(`[data-testid=pending-account]:visible:has-text("${id}")`).count() === 1, `User ID start "${id.slice(0, 4)}" finds the account`);
    }

    // ---- Users → Customers: server search kept, list filters added
    await p.goto(`${B}/admin/app-users/customers`);
    await ready(p);
    check(await p.locator("[data-testid=list-tools] select[aria-label=Status]").count() === 1, "Users → Customers: Status filter");

    check(errors.length === 0, `no page errors (${errors.join(" | ")})`);
  } finally {
    await b.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
