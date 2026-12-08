/**
 * Staff teams: Teams tab lists Engineering / Operations / Courier / Shops with their people; add a team, move someone
 * into it (Team column, Edit → Save), remove the team (people keep access).
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/staff-teams.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin } = require("./_admin.cjs");
const { ensureCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });

(async () => {
  sql("delete from rate_limits");
  const mail = `teamguy-${RUN}@example.com`;
  const uid = await ensureCustomer(mail, "TeamE2E2026x");
  sql(`insert into profiles (id, full_name, role_id) values ('${uid}', 'Team Person ${RUN}', (select id from admin_roles where key = 'staff'))`);
  const b = await chromium.launch();
  try {
    check(sql(`select t.key from profiles p join staff_teams t on t.id = p.team_id where p.id = '${uid}'`) === "operations", "new staff member joins Operations by default");
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    o.on("dialog", (d) => d.accept());
    await adminLogin(o, B, OWNER.email, OWNER.password);
    await o.goto(`${B}/admin/staff?tab=teams`);
    const txt = await o.locator("[data-testid=teams]").innerText();
    check(["Engineering", "Operations", "Courier", "Shops"].every((t) => txt.includes(t)) && txt.includes(`Team Person ${RUN}`), "Teams tab: the four teams with their people");
    const team = `Customer care ${RUN}`;
    await o.fill("[data-testid=new-team-name]", team);
    await o.click("button:has-text('Add team')");
    await toast(o, "Team added");
    const tid = sql(`select id from staff_teams where name = '${team}'`);
    check(!!tid, "a team is added");
    // move the person (Team column; saved information is locked until Edit)
    await o.goto(`${B}/admin/staff?tab=team`);
    const row = o.locator("tr", { has: o.locator(`[aria-label="Team for Team Person ${RUN}"]`) });
    await row.locator("form:has([data-testid=team-select]) [data-testid=edit-unlock]").click();
    await row.locator("[data-testid=team-select]").selectOption(tid);
    await row.locator("form:has([data-testid=team-select]) button[type=submit]").click();
    await toast(o, "Team updated");
    check(sql(`select team_id from profiles where id = '${uid}'`) === tid, "staff member moved to the new team");
    await o.goto(`${B}/admin/staff?tab=teams`);
    check((await o.locator(`[data-team="${team}"]`).innerText()).includes(`Team Person ${RUN}`), "listed under the new team");
    // remove the team
    await o.locator(`[data-team="${team}"] summary`).click();
    await o.locator(`[data-team="${team}"] button:has-text('Remove team')`).click();
    await toast(o, "Team removed");
    check(sql(`select coalesce(team_id::text, 'none') || '|' || is_active from profiles where id = '${uid}'`) === "none|true", "team removed: the person keeps access, without a team");
    check(sql(`select count(*) from audit_logs where action in ('team_created', 'staff_team_set', 'team_deleted') and created_at > now() - interval '10 minutes'`) >= "3", "changes in the Activity log");
  } catch (err) {
    check(false, `crashed: ${err.message.split("\n")[0]}`);
  } finally {
    await b.close();
    sql(`update profiles set is_active = false where id = '${uid}'`);
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
