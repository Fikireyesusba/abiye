/**
 * 0195: the Directory in the team chat (service portal) — every office staff member's work contact card: search,
 * team filter, profile with email / phone / manager, Message opens a direct chat. Nothing private, no couriers.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/chat-directory.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { serviceLogin } = require("./_admin.cjs");
const { ensureCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);

async function person(kind, role, job, extra = "") {
  const mail = `dir-${kind}-${RUN}@example.com`;
  const id = await ensureCustomer(mail, "DirE2E2026x");
  const name = `Dir ${kind} ${RUN}`;
  sql(`insert into profiles (id, full_name, role_id) values ('${id}', '${name}', (select id from admin_roles where key = '${role}'))
       on conflict (id) do update set role_id = excluded.role_id, full_name = excluded.full_name, is_active = true`);
  sql(`insert into employees (profile_id, full_name, job_title, start_date, phone, location, about, personal_email${extra ? ", manager_id" : ""})
       values ('${id}', '${name}', '${job}', current_date - 30, '+2519110${String(Date.now()).slice(-5)}', 'Bole office', 'Ask me about ${kind}', 'home-${RUN}@gmail.com'${extra ? `, ${extra}` : ""})
       on conflict (profile_id) do update set full_name = excluded.full_name, job_title = excluded.job_title, phone = excluded.phone,
         location = excluded.location, about = excluded.about, personal_email = excluded.personal_email, status = 'active'${extra ? ", manager_id = excluded.manager_id" : ""}`);
  return { mail, id, name };
}

(async () => {
  sql("delete from rate_limits where true");
  const boss = await person("boss", "manager", "Head of support");
  const agent = await person("agent", "staff", `Refund specialist ${RUN}`, `(select id from employees where profile_id = '${boss.id}')`);
  const courier = await person("courier", "courier", "Rider");
  const b = await chromium.launch();
  try {
    const p = await (await b.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
    await serviceLogin(p, B, agent.mail);
    await p.goto(`${B}/service/chat`);
    await p.click("[data-testid=chat-sidebar] [data-testid=chat-directory-link]");
    await p.waitForSelector("[data-testid=chat-directory]");
    check(await p.locator('nav a[href="/service/chat/directory"]').count() >= 1, "Directory in the service portal menu and the chat sidebar");
    const all = await p.locator("[data-testid=directory-card]").count();
    check(all >= 2 && await p.locator(`[data-testid=directory-card][data-person="${boss.id}"]`).count() === 1, `everyone on staff listed (${all})`);
    check(await p.locator(`[data-testid=directory-card][data-person="${courier.id}"]`).count() === 0, "couriers are not listed");

    // search by job title
    await p.fill("[data-testid=directory-search]", `Refund specialist ${RUN}`);
    await p.click("[data-testid=directory-go]");
    await p.waitForURL(/q=Refund/);
    check(await p.locator("[data-testid=directory-card]").count() === 1, "search by job title finds one person");

    // open the boss's card from the agent's card (manager link)
    await p.click(`[data-testid=directory-card][data-person="${agent.id}"]`);
    await p.waitForSelector(`[data-testid=directory-profile][data-person="${agent.id}"]`);
    const card = await p.locator("[data-testid=directory-profile]").innerText();
    check(card.includes(`Refund specialist ${RUN}`) && card.includes("Bole office") && card.includes(agent.mail) && card.includes("Ask me about agent"),
      "profile: job title, location, work email, about");
    check(!card.includes(`home-${RUN}`), "personal email never shown");
    await p.click("[data-testid=directory-manager]");
    await p.waitForSelector(`[data-testid=directory-profile][data-person="${boss.id}"]`);
    const bossCard = await p.locator("[data-testid=directory-profile]").innerText();
    check(bossCard.includes("Head of support") && /1 person reports/.test(bossCard), "manager link opens the manager's card (1 person reports)");
    check((await p.getAttribute("[data-testid=directory-call]", "href"))?.startsWith("tel:+2519110") && (await p.getAttribute("[data-testid=directory-email]", "href")) === `mailto:${boss.mail}`,
      "Call and Email buttons");

    // Message → direct chat
    await p.click("[data-testid=directory-message]");
    await p.waitForURL(/\/service\/chat\/[0-9a-f-]{36}$/);
    const room = p.url().split("/").pop();
    check(sql(`select kind || ':' || (select count(*) from chat_members where room_id = '${room}') from chat_rooms where id = '${room}'`) === "direct:2",
      "Message opens a direct chat with them");

    // on leave shows until when
    sql(`update employees set status = 'on_leave', leave_kind = 'sick', leave_from = current_date, leave_until = current_date + 5 where profile_id = '${boss.id}'`);
    await p.goto(`${B}/service/chat/directory?p=${boss.id}`);
    const st = await p.locator("[data-testid=directory-status]").innerText();
    check(st.startsWith("On leave until") && !(await p.locator("[data-testid=directory-profile]").innerText()).toLowerCase().includes("sick"), `on leave: "${st}" (never the reason)`);

    // phone layout: list, then the card on its own
    const m = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await serviceLogin(m, B, agent.mail);
    await m.goto(`${B}/service/chat/directory?p=${boss.id}`);
    check(await m.locator("[data-testid=directory-profile]").isVisible() && !(await m.locator("[data-testid=directory-search]").isVisible()), "phone: the card fills the screen");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    sql(`update employees set status = 'active', leave_kind = null, leave_from = null, leave_until = null where profile_id in ('${boss.id}')`);
    await b.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((x) => x.startsWith("FAIL")).length;
  console.log(failed ? `${failed} FAILED` : `${results.length}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
