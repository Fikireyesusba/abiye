/**
 * Abiye Chat (0183): a team lead creates a public channel and a group; a staff member finds the channel, joins and
 * writes; unread counts; direct messages; text only (pasted files refused); edit / remove own message; the chat admin
 * (Super Admin) manages and archives rooms but never sees direct messages; links from the admin and service portals.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/team-chat.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin, hrLogin, serviceLogin } = require("./_admin.cjs");
const { ensureCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });

async function staffAccount(kind, role) {
  const mail = `chat-${kind}-${RUN}@example.com`;
  const id = await ensureCustomer(mail, "ChatE2E2026x");
  sql(`insert into profiles (id, full_name, role_id) values ('${id}', 'Chat ${kind} ${RUN}', (select id from admin_roles where key = '${role}'))
       on conflict (id) do update set role_id = excluded.role_id, full_name = excluded.full_name, is_active = true`);
  return { mail, id };
}

(async () => {
  sql("delete from rate_limits where true");
  const lead = await staffAccount("lead", "manager");
  const agent = await staffAccount("agent", "staff");
  const b = await chromium.launch();
  try {
    // ---- team lead: Team chat in the service portal menu (0186) → new channel + group
    const l = await (await b.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
    l.on("dialog", (d) => d.accept());
    await serviceLogin(l, B, lead.mail);
    await l.goto(`${B}/service`);
    await l.click('nav a[href="/service/chat"]');
    await l.waitForSelector("[data-testid=chat-portal]");
    check(await l.locator("[data-testid=chat-sidebar] [data-testid=chat-new-link]").count() === 1 && await l.locator("[data-testid=chat-sidebar] [data-testid=chat-manage-link]").count() === 0, "team lead: can create rooms, no Manage chat");
    await l.click("[data-testid=chat-sidebar] [data-testid=chat-new-link]");
    await l.fill("[data-testid=chat-room-name-input]", `Support ${RUN}`);
    await l.fill("input[name=topic]", "Customer service team");
    await l.click("button:has-text('Create')");
    await l.waitForURL(/\/service\/chat\/[0-9a-f-]{36}$/);
    const channel = l.url().split("/").pop();
    check((await l.locator("[data-testid=chat-room-name]").innerText()).includes(`Support ${RUN}`), "channel created and opened");
    await l.fill("[data-testid=team-input]", `Welcome to the support channel ${RUN}`);
    await l.press("[data-testid=team-input]", "Enter");
    await l.waitForSelector(`[data-testid=team-message-body]:has-text("Welcome to the support channel ${RUN}")`);
    check(sql(`select count(*) from chat_messages where room_id = '${channel}'`) === "1", "message saved");
    // group with the agent
    await l.goto(`${B}/service/chat/new`);
    await l.check("[data-testid=chat-kind-group]");
    await l.fill("[data-testid=chat-room-name-input]", `Night team ${RUN}`);
    await l.check(`[data-testid=chat-member-pick] input[data-person="${agent.id}"]`);
    await l.click("button:has-text('Create')");
    await l.waitForURL(/\/service\/chat\/[0-9a-f-]{36}$/);
    const group = l.url().split("/").pop();
    check(sql(`select is_private || ':' || (select count(*) from chat_members where room_id = '${group}') from chat_rooms where id = '${group}'`) === "true:2", "group: private, lead + agent");
    // text only: a pasted file is refused
    await l.evaluate(() => {
      const ta = document.querySelector("[data-testid=team-input]");
      const dt = new DataTransfer(); dt.items.add(new File(["x"], "secret.pdf", { type: "application/pdf" }));
      ta.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await toast(l, "text only");
    check(true, "pasting a file is refused (text only)");

    // ---- agent: cannot create; browse → view → join → write; group with unread
    const a = await (await b.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
    a.on("dialog", (d) => d.accept());
    await serviceLogin(a, B, agent.mail);
    await a.goto(`${B}/service/chat`);
    check(await a.locator("[data-testid=chat-new-link]").count() === 0, "staff: no New channel or group");
    const groupLink = a.locator(`[data-testid=chat-sidebar] [data-testid=chat-room-link][data-room="${group}"]`);
    check(await groupLink.count() === 1, "agent sees the group in the side bar");
    await a.goto(`${B}/service/chat/new`);
    check((await a.locator("body").innerText()).includes("404") || (await a.title()).includes("404") || await a.locator("[data-testid=chat-room-name-input]").count() === 0, "staff cannot open New channel");
    await a.goto(`${B}/service/chat/browse`);
    await a.click(`[data-testid=chat-channel][data-room="${channel}"] a`);
    await a.waitForURL(new RegExp(channel));
    check(await a.locator("[data-testid=team-read-only]").count() === 1 && (await a.locator("[data-testid=team-messages]").innerText()).includes("Welcome to the support channel"),
      "before joining: reads the channel, cannot write");
    await a.click("[data-testid=chat-join] button");
    await toast(a, "Joined");
    await a.waitForSelector("[data-testid=team-input]", { timeout: 15000 });
    await a.fill("[data-testid=team-input]", `Thanks, happy to help ${RUN}`);
    await a.click("[data-testid=team-send]");
    await a.waitForSelector(`[data-testid=team-message-body]:has-text("happy to help ${RUN}")`);
    // edit and remove own message
    const mine = a.locator("[data-testid=team-message][data-mine=true]").last();
    await mine.hover();
    await mine.locator("[data-testid=team-edit]").click();
    await a.fill("[data-testid=team-edit-input]", `Thanks, glad to help ${RUN}`);
    await a.press("[data-testid=team-edit-input]", "Enter");
    await a.waitForSelector(`[data-testid=team-message-body]:has-text("glad to help ${RUN}")`);
    check(sql(`select edited_at is not null from chat_messages where room_id = '${channel}' and author_id = '${agent.id}'`) === "t", "edited (marked as edited)");

    // lead sees the new message arrive without reloading (polling) and an unread count for the channel
    await l.goto(`${B}/service/chat/${group}`);
    await l.waitForSelector(`[data-testid=chat-room-link][data-room="${channel}"][data-unread="1"]`, { timeout: 15000 });
    check(true, "lead: unread count on the channel");
    await l.click(`[data-testid=chat-room-link][data-room="${channel}"]`);
    await l.waitForSelector(`[data-testid=team-message-body]:has-text("glad to help ${RUN}")`);
    await l.waitForSelector(`[data-testid=chat-sidebar] [data-testid=chat-room-link][data-room="${channel}"][data-unread="0"]`, { timeout: 15000 });
    check(true, "opening the channel reads it");
    await a.goto(`${B}/service/chat/${channel}`);
    await l.fill("[data-testid=team-input]", `Live message ${RUN}`);
    await l.press("[data-testid=team-input]", "Enter");
    await a.waitForSelector(`[data-testid=team-message-body]:has-text("Live message ${RUN}")`, { timeout: 15000 });
    check(true, "new messages appear for others within seconds");

    // ---- tone + unread number on the menu (while on another page)
    await a.goto(`${B}/service/chat`);
    await a.click("body"); // browsers allow sound only after a click
    await a.waitForFunction(() => document.documentElement.dataset.chatUnread !== undefined, null, { timeout: 15000 });
    const tones = async () => Number(await a.evaluate(() => document.documentElement.dataset.chatTone ?? 0));
    const before = await tones();
    await l.fill("[data-testid=team-input]", `Ping ${RUN}`);
    await l.press("[data-testid=team-input]", "Enter");
    await a.waitForFunction((n) => Number(document.documentElement.dataset.chatTone ?? 0) > n, before, { timeout: 20000 });
    check(await a.evaluate(() => document.documentElement.dataset.lastSound) === "message", "a colleague's message plays the chat tone");
    await a.waitForSelector("nav a[href='/service/chat'] span[aria-label*='unread team chat']", { timeout: 20000 });
    check(Number(await a.locator("nav a[href='/service/chat'] span[aria-label*='unread team chat']").first().innerText()) >= 1, "Team chat menu item shows the unread number");
    check((await a.locator("[data-testid=chat-unread-total]").first().innerText()).includes("unread"), "the chat side bar shows the unread total");
    // switched off: no tone (the number still counts)
    await a.click("[data-testid=chat-sidebar] [data-testid=chat-sound-toggle]");
    check(await a.locator("[data-testid=chat-sidebar] [data-testid=chat-sound-toggle][data-on=false]").count() === 1, "message sound can be switched off");
    const muted = await tones();
    const unreadBefore = Number(await a.evaluate(() => document.documentElement.dataset.chatUnread));
    await l.fill("[data-testid=team-input]", `Ping again ${RUN}`);
    await l.press("[data-testid=team-input]", "Enter");
    await a.waitForFunction((n) => Number(document.documentElement.dataset.chatUnread ?? 0) > n, unreadBefore, { timeout: 20000 });
    check(await tones() === muted, "sound off: no tone");
    await a.click("[data-testid=chat-sidebar] [data-testid=chat-sound-toggle]");

    // ---- direct message
    await a.goto(`${B}/service/chat/browse?q=${encodeURIComponent(`lead ${RUN}`)}`);
    await a.click(`[data-testid=chat-person][data-person="${lead.id}"] button:has-text('Message')`);
    await a.waitForURL(/\/service\/chat\/[0-9a-f-]{36}$/);
    const dm = a.url().split("/").pop();
    check(sql(`select kind from chat_rooms where id = '${dm}'`) === "direct" && await a.locator("[data-testid=chat-details]").count() === 0, "direct chat opened (no member panel)");
    await a.fill("[data-testid=team-input]", `Private note for you ${RUN}`);
    await a.press("[data-testid=team-input]", "Enter");
    await a.waitForSelector(`[data-testid=team-message-body]:has-text("Private note for you ${RUN}")`);

    // ---- hide the direct message (own list only; comes back with a new message or when opened again)
    const dmRow = (page) => page.locator(`[data-testid=chat-sidebar] [data-testid=chat-room-link][data-room="${dm}"]`);
    check(await a.locator("[data-testid=chat-hide-direct]").count() === 1, "direct chat: Hide conversation button");
    await a.locator(`[data-testid=chat-sidebar] li:has([data-room="${dm}"]) [data-testid=chat-hide-dm]`).first().click();
    await a.waitForURL(/\/service\/chat$/);
    await a.waitForFunction((id) => !document.querySelector(`[data-testid=chat-sidebar] [data-room="${id}"]`), dm, { timeout: 10000 }).catch(() => {});
    check(await dmRow(a).count() === 0 && sql(`select count(*) from chat_messages where room_id = '${dm}'`) !== "0", "hide (×): gone from my list, messages kept");
    await l.goto(`${B}/service/chat`);
    await l.waitForSelector(`[data-testid=chat-sidebar] [data-room="${dm}"]`, { timeout: 10000 }).catch(() => {});
    check(await dmRow(l).count() >= 1, "the other person still sees it");
    sql(`update chat_members set hidden_at = now() - interval '1 minute' where room_id = '${dm}' and profile_id = '${agent.id}'`);
    await l.goto(`${B}/service/chat/${dm}`);
    await l.fill("[data-testid=team-input]", `Back again ${RUN}`);
    await l.press("[data-testid=team-input]", "Enter");
    await l.waitForSelector(`[data-testid=team-message-body]:has-text("Back again ${RUN}")`);
    await a.waitForSelector(`[data-testid=chat-sidebar] [data-room="${dm}"]`, { timeout: 15000 }).catch(() => {});
    check(await dmRow(a).count() >= 1, "a new message brings it back");
    await a.goto(`${B}/service/chat/${dm}`);
    await a.locator("[data-testid=chat-hide-direct] button").click();
    await a.waitForURL(/\/service\/chat$/);
    await a.waitForFunction((id) => !document.querySelector(`[data-testid=chat-sidebar] [data-room="${id}"]`), dm, { timeout: 10000 }).catch(() => {});
    check(await dmRow(a).count() === 0, "Hide conversation (in the chat): gone from my list");
    await a.goto(`${B}/service/chat/browse?q=${encodeURIComponent(`lead ${RUN}`)}`);
    await a.click(`[data-testid=chat-person][data-person="${lead.id}"] button:has-text('Message')`);
    await a.waitForURL(new RegExp(`/service/chat/${dm}$`));
    await a.waitForSelector(`[data-testid=chat-sidebar] [data-room="${dm}"]`, { timeout: 10000 }).catch(() => {});
    check(await dmRow(a).count() >= 1 && (await a.locator("[data-testid=team-message-body]").allInnerTexts()).some((t) => t.includes(`Private note for you ${RUN}`)), "Message again: same conversation, history kept, back in my list");

    // ---- Super Admin: Manage chat — rooms listed, direct chats only counted, archive
    const o = await (await b.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
    o.on("dialog", (d) => d.accept());
    await serviceLogin(o, B, OWNER.email);
    await o.goto(`${B}/service/chat/manage`);
    check(await o.locator(`[data-testid=chat-admin-room][data-room="${channel}"]`).count() === 1 && await o.locator(`[data-testid=chat-admin-room][data-room="${group}"]`).count() === 1,
      "Manage chat lists the channel and the group");
    check(await o.locator(`[data-testid=chat-admin-room][data-room="${dm}"]`).count() === 0 && (await o.locator("[data-testid=chat-admin-summary]").innerText()).includes("direct chats (private"), "direct chats are only counted");
    await o.goto(`${B}/service/chat/${dm}`);
    check(await o.locator("[data-testid=chat-room]").count() === 0, "admin cannot open a direct chat");
    await o.goto(`${B}/service/chat/${channel}`);
    check(await o.locator("[data-testid=team-read-only]").count() === 1, "admin (not a member) reads the channel");
    await o.goto(`${B}/service/chat/manage`);
    await o.locator(`[data-testid=chat-admin-room][data-room="${channel}"] button:has-text('Archive')`).click();
    await toast(o, "Archived");
    check(sql(`select archived_at is not null from chat_rooms where id = '${channel}'`) === "t", "channel archived");
    await a.goto(`${B}/service/chat/${channel}`);
    check((await a.locator("[data-testid=team-read-only]").innerText()).includes("archived") && await a.locator(`[data-testid=chat-room-link][data-room="${channel}"]`).count() === 0,
      "archived: read only, gone from the side bar");

    // ---- old admin links forward to the service portal; the HR portal has no chat button
    const ad = await (await b.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
    await adminLogin(ad, B, OWNER.email, OWNER.password);
    await ad.goto(`${B}/admin`);
    check(await ad.locator('nav a[href="/admin/chat"], nav a[href="/service/chat"]').count() === 0, "admin portal: no Team chat in the menu (service portal only)");
    const h = await (await b.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
    await hrLogin(h, B, OWNER.email);
    check(await h.locator("[data-testid=hr-team-chat]").count() === 0, "HR portal: no Team chat button");
    // staff in the admin portal (OCS): no Team chat either
    const adm = await (await b.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
    await adminLogin(adm, B, agent.mail, "ChatE2E2026x");
    await adm.goto(`${B}/admin`);
    check(await adm.locator('nav a[href="/admin/chat"], nav a[href="/service/chat"]').count() === 0, "staff admin portal: no Team chat");
  } catch (err) {
    check(false, `crashed: ${err.message.split("\n")[0]} ${err.stack.split("\n").find((l) => l.includes("team-chat.smoke")) ?? ""}`);
  } finally {
    await b.close();
    sql(`update profiles set is_active = false where id in ('${lead.id}', '${agent.id}')`);
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
