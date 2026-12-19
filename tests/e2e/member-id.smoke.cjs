/**
 * Member ID (6 random letters/digits for customers and staff) and Track order for signed-in customers only.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/member-id.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin } = require("./_admin.cjs");
const { ensureCustomer, loginCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);

(async () => {
  sql("delete from rate_limits where true");
  const email = `member-${RUN}@example.com`;
  const uid = await ensureCustomer(email, "MemberE2E2026x");
  const mid = sql(`select member_id from customer_accounts where id = '${uid}'`);
  check(/^[1-9][0-9]{5}$/.test(mid), `new customer got a member ID (${mid})`);
  const b = await chromium.launch();
  try {
    // ---- signed out: My orders (and the old Track order link) asks to sign in
    const anon = await (await b.newContext()).newPage();
    await anon.goto(`${B}/track-order`);
    check(new URL(anon.url()).pathname === "/account/login", "orders: signed-out visitors are sent to sign in");

    // ---- customer sees their ID on My account
    const c = await (await b.newContext()).newPage();
    await loginCustomer(c, B, email, "MemberE2E2026x");
    await c.goto(`${B}/account/details`);
    check((await c.locator("[data-testid=profile-user-id]").innerText()).includes(mid), "Personal details show the member ID");
    await c.goto(`${B}/track-order`);
    check(new URL(c.url()).pathname === "/account/orders", "signed in: tracking is in My orders");

    // ---- admin: list, search by ID, customer page, staff list
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    await adminLogin(o, B, OWNER.email, OWNER.password);
    await o.goto(`${B}/admin/customers?q=${mid}`);
    check(new URL(o.url()).pathname === "/admin/app-users/customers", "the old customer list opens Users → Customers");
    const rows = o.locator("[data-testid=app-user-row]");
    check(await rows.count() === 1 && (await rows.first().innerText()).includes(mid),
      "customers: search by User ID finds exactly that customer");
    await o.goto(`${B}/admin/customers/${uid}`);
    check((await o.locator("main").innerText()).includes(`${mid}`), "customer page shows the member ID");
    await o.goto(`${B}/admin/staff?tab=team&team=${sql(`select coalesce(team_id, 0) from profiles where id = (select id from auth.users where email = 'owner@abiye.local')`)}`);
    const ownerMid = sql("select a.member_id from customer_accounts a join auth.users u on u.id = a.id where u.email = 'owner@abiye.local'");
    check(/^[1-9][0-9]{5}$/.test(ownerMid) && (await o.locator("main").innerText()).includes(`${ownerMid}`), `staff list shows staff member IDs (${ownerMid})`);
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    await b.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
