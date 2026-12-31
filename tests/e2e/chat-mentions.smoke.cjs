/**
 * Team chat mentions + sounds (0197): typing "@" opens the member list; @Name and @all are sent as mentions; the person
 * mentioned gets the mention tone (not the message tone), a "mentioned you" pop-up and an @ badge; a plain message plays
 * the message tone; messages that mention me stand out; editing shows @Name again.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/chat-mentions.smoke.cjs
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
const tones = (p) => p.evaluate(() => ({ msg: Number(document.documentElement.dataset.chatTone ?? 0), mention: Number(document.documentElement.dataset.chatMentionTone ?? 0) }));
const until = async (fn, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 500)); } return false; };

async function staffAccount(kind, role) {
  const mail = `mention-${kind}-${RUN}@example.com`;
  const id = await ensureCustomer(mail, "ChatE2E2026x");
  sql(`insert into profiles (id, full_name, role_id) values ('${id}', 'Mention ${kind} ${RUN}', (select id from admin_roles where key = '${role}'))
       on conflict (id) do update set role_id = excluded.role_id, full_name = excluded.full_name, is_active = true`);
  return { mail, id, name: `Mention ${kind} ${RUN}` };
}

(async () => {
  sql("delete from rate_limits where true");
  const lead = await staffAccount("lead", "manager");
  const ana = await staffAccount("ana", "staff");
  const ben = await staffAccount("ben", "staff");
  const group = sql(`with r as (insert into chat_rooms (kind, name, is_private, created_by) values ('group', 'Mentions ${RUN}', true, '${lead.id}') returning id)
    , m as (insert into chat_members (room_id, profile_id, role) select r.id, p.id, case when p.id = '${lead.id}' then 'owner' else 'member' end from r,
       (values ('${lead.id}'::uuid), ('${ana.id}'::uuid), ('${ben.id}'::uuid)) p(id) returning room_id) select id from r`);
  const b = await chromium.launch();
  try {
    const open = async (who) => {
      const p = await (await b.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
      await serviceLogin(p, B, who.mail);
      await p.goto(`${B}/service/chat`);
      await p.waitForSelector("[data-testid=chat-portal]");
      await p.mouse.click(5, 5); // a click lets the browser play sound
      return p;
    };
    const l = await open(lead);
    const a = await open(ana);
    const bn = await open(ben);
    await new Promise((r) => setTimeout(r, 9000)); // the notifiers have read the counts once

    // ---- lead: "@" opens the member list; pick Ana with the keyboard
    await l.goto(`${B}/service/chat/${group}`);
    await l.click("[data-testid=team-input]");
    await l.keyboard.type("Hello @Mention an");
    await l.waitForSelector("[data-testid=team-mention-list]");
    const opts = await l.locator("[data-testid=team-mention-option]").allInnerTexts();
    check(opts.length === 1 && opts[0].includes(ana.name), "typing @ shows matching members (not myself)");
    await l.keyboard.press("Enter");
    check((await l.inputValue("[data-testid=team-input]")) === `Hello @${ana.name} `, "Enter picks the person: @Name in the box");
    await l.keyboard.type("please check INC-1");
    await l.keyboard.press("Enter");
    await l.waitForSelector(`[data-testid=team-message-body]:has-text("please check INC-1")`);
    check(sql(`select body from chat_messages where room_id = '${group}' order by id desc limit 1`) === `Hello <@${ana.id}> please check INC-1`, "sent as a mention token");
    check(sql(`select string_agg(profile_id::text, ',') from chat_mentions where room_id = '${group}'`) === ana.id, "only Ana is mentioned");
    check(await l.locator("[data-testid=team-mention]").first().innerText() === `@${ana.name}`, "the message shows @Name");

    // ---- Ana: mention tone + pop-up + badge; Ben: the message tone only
    check(await until(async () => (await tones(a)).mention >= 1), "Ana: the mention tone plays");
    check(await a.locator(`[data-sonner-toast]:has-text("${lead.name} mentioned you in")`).count() >= 1, "Ana: \"… mentioned you in …\" pop-up");
    check((await tones(a)).msg === 0, "Ana: not the ordinary message tone for a mention");
    check(await until(async () => (await tones(bn)).msg >= 1), "Ben: the new-message tone plays");
    check((await tones(bn)).mention === 0, "Ben: no mention tone (not mentioned)");
    await a.goto(`${B}/service/chat`);
    const badge = a.locator(`[data-testid=chat-room-link][data-room="${group}"] [data-testid=chat-mention-badge]`);
    check(await until(async () => (await badge.count()) >= 1), "Ana: @ badge on the conversation");
    check((await a.locator("[data-testid=chat-mention-total]").first().innerText()).includes("1 mention"), "Ana: \"1 mention\" under the menu");
    await a.locator(`[data-testid=chat-room-link][data-room="${group}"]:visible`).first().click();
    await a.waitForSelector("[data-testid=team-message][data-mention=true]");
    check(await a.locator("[data-testid=team-mention][data-me=true]").count() === 1, "Ana: the message that mentions her stands out");
    // Received messages on the left, my own on the right.
    const side = async (page, mine) => {
      const box = await page.locator(`[data-testid=team-message][data-mine=${mine}] [data-testid=team-message-body]`).first().boundingBox();
      const area = await page.locator("[data-testid=team-messages]").boundingBox();
      return box.x + box.width / 2 > area.x + area.width / 2 ? "right" : "left";
    };
    check(await side(a, false) === "left", "Ana: a received message is on the left");
    check(await side(l, true) === "right", "lead: their own message is on the right");
    await l.screenshot({ path: process.env.CHAT_SHOT ?? "/dev/null" }).catch(() => {});
    await a.goto(`${B}/service/chat`);
    check(await until(async () => (await badge.count()) === 0), "opening the conversation clears the @ badge");

    // ---- @all from the @ button; Ben gets the mention pop-up
    const before = await tones(bn);
    await l.click("[data-testid=team-mention-button]");
    await l.waitForSelector("[data-testid=team-mention-option][data-id=all]");
    await l.click("[data-testid=team-mention-option][data-id=all]");
    await l.keyboard.type("standup in 5");
    await l.keyboard.press("Enter");
    await l.waitForSelector(`[data-testid=team-message-body]:has-text("standup in 5")`);
    check(sql(`select count(*) from chat_mentions cm join chat_messages m on m.id = cm.message_id where m.room_id = '${group}' and m.body = '<@all> standup in 5' and cm.is_all`) === "2", "@all: Ana and Ben are mentioned");
    check(await until(async () => (await tones(bn)).mention > before.mention), "Ben: mention tone for @all");
    check(await bn.locator(`[data-sonner-toast]:has-text("mentioned @all in")`).count() >= 1, "Ben: \"… mentioned @all in …\" pop-up");

    // ---- editing shows @Name, not the token
    await l.locator("[data-testid=team-message][data-mine=true]").first().hover();
    await l.locator("[data-testid=team-message][data-mine=true]").first().locator("[data-testid=team-edit]").click();
    check((await l.inputValue("[data-testid=team-edit-input]")).startsWith(`Hello @${ana.name}`), "edit: the box shows @Name");
    await l.keyboard.press("Escape");

    // ---- emoji picker: insert at the cursor; an emoji-only message is shown big
    await l.click("[data-testid=team-input]");
    await l.keyboard.type("Thanks ");
    await l.click("[data-testid=team-emoji-button]");
    await l.waitForSelector("[data-testid=team-emoji-picker]");
    await l.locator("[data-testid=team-emoji][aria-label='🎉']").first().click();
    check(await l.locator("[data-testid=team-emoji-picker]").count() === 0 && (await l.inputValue("[data-testid=team-input]")) === "Thanks 🎉", "emoji picker: the emoji goes into the message");
    await l.keyboard.type(" all");
    await l.keyboard.press("Enter");
    await l.waitForSelector(`[data-testid=team-message-body]:has-text("Thanks 🎉 all")`);
    await l.click("[data-testid=team-emoji-button]");
    check(await l.locator("[data-testid=team-emoji-picker] p:has-text('Recent') + div [aria-label='🎉']").count() === 1, "emoji picker: recently used first");
    await l.locator("[data-testid=team-emoji][aria-label='👍']").first().click();
    await l.keyboard.press("Enter");
    await l.waitForSelector("[data-testid=team-message-body][data-emoji-only=true]");
    check(sql(`select body from chat_messages where room_id = '${group}' order by id desc limit 1`) === "👍", "an emoji-only message is saved and shown big");

    // ---- the desktop alerts switch is there
    check(await a.locator("[data-testid=chat-desktop-toggle]").count() >= 1, "\"Desktop alerts for @mentions\" switch in the side bar");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    await b.close();
    sql(`update profiles set is_active = false where id in ('${lead.id}', '${ana.id}', '${ben.id}')`);
  }
  console.log(results.join("\n"));
  const failed = results.filter((x) => x.startsWith("FAIL")).length;
  console.log(failed ? `${failed} FAILED` : `${results.length}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
