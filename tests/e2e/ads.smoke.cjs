/**
 * Home page advertisements (Admin → Advertisements, ads.manage) and Fiki for visitors who are not signed in.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/ads.smoke.cjs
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
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 30000 });

const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
// The start of an MP4 file (enough for the content check; it does not need to play here).
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, 0x69, 0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f, 0x32]), Buffer.alloc(2000)]);
const FAKE = Buffer.from("<html><script>alert(1)</script></html>".padEnd(200, " "));

async function addAd(page, { title, file, link, order }) {
  await page.goto(`${B}/admin/ads?tab=new`);
  await page.setInputFiles("[data-testid=ad-file]", file);
  await page.fill("[data-testid=ad-title]", title);
  if (link) await page.fill("[data-testid=ad-link]", link);
  if (order != null) await page.fill("input[name=sort_order]", String(order));
  await page.click("button:has-text('Add advertisement')");
}

async function openChat(page) {
  await page.click("[data-testid=visitor-fiki] [data-testid=support-chat-open]");
  await page.waitForSelector("[data-testid=support-chat]");
}
async function ask(page, text) {
  const before = await page.locator("[data-testid=support-chat-bot], [data-testid=support-chat-say]").count();
  await page.fill("[data-testid=support-chat-input]", text);
  await page.click("[data-testid=support-chat-send]");
  await page.waitForFunction((n) => document.querySelectorAll("[data-testid=support-chat-bot], [data-testid=support-chat-say]").length > n, before, { timeout: 20000 });
}
const stage = (page) => page.locator("[data-testid=support-chat]").getAttribute("data-stage");

(async () => {
  sql("delete from rate_limits where true; delete from app_terms where true; delete from site_ads where true; update fikir_settings set enabled = true");
  const convBefore = Number(sql("select count(*) from fikir_conversations"));
  const custEmail = `ads-${RUN}@example.com`;
  await ensureCustomer(custEmail, "AdsE2E2026xxyy");
  const b = await chromium.launch();
  try {
    // ---- no ads: the hero looks as before
    const v = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await v.goto(`${B}/`);
    check(await v.locator("[data-testid=home-hero]").count() === 1 && await v.locator("[data-testid=hero-ads]").count() === 0, "no ads: the top banner has no ad box");

    // ---- admin adds ads
    const o = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await adminLogin(o, B, OWNER.email, OWNER.password);
    await o.goto(`${B}/admin`);
    check(await o.locator('nav a[href="/admin/ads"]').count() >= 1, "Super Admin sees Advertisements in the menu");
    await addAd(o, { title: `Video ${RUN}`, file: { name: "promo.mp4", mimeType: "video/mp4", buffer: MP4 }, link: "/shop", order: 1 });
    await toast(o, "Advertisement added");
    check(sql(`select kind from site_ads where title = 'Video ${RUN}'`) === "video", "a video ad is saved as a video");
    await addAd(o, { title: `Gif ${RUN}`, file: { name: "moving.gif", mimeType: "image/gif", buffer: GIF }, link: "https://example.com/sale", order: 2 });
    await toast(o, "Advertisement added");
    check(sql(`select kind from site_ads where title = 'Gif ${RUN}'`) === "gif", "a GIF ad is saved as a GIF");
    const objectsBefore = Number(sql("select count(*) from storage.objects where bucket_id = 'site-ads'"));
    await addAd(o, { title: `Fake ${RUN}`, file: { name: "fake.gif", mimeType: "image/gif", buffer: FAKE } });
    await toast(o, "is not a picture");
    check(sql(`select count(*) from site_ads where title = 'Fake ${RUN}'`) === "0", "a file that is not really a picture/GIF/video is refused");
    check(Number(sql("select count(*) from storage.objects where bucket_id = 'site-ads'")) === objectsBefore, "the refused file is deleted from storage");
    await addAd(o, { title: `Badlink ${RUN}`, file: { name: "x.gif", mimeType: "image/gif", buffer: GIF }, link: "javascript:alert(1)" });
    await toast(o, "Link:");
    check(Number(sql("select count(*) from storage.objects where bucket_id = 'site-ads'")) === objectsBefore, "an ad refused for its link leaves no file behind");
    await o.goto(`${B}/admin/ads`);
    check(await o.locator("[data-testid=ad-row]").count() === 2, "the list shows both ads");
    check(await o.locator("[data-testid=ad-row]").first().locator("[data-testid=ad-row-priority]").innerText() === "P1"
      && await o.locator("[data-testid=ad-row]").first().getAttribute("data-status") === "first"
      && await o.locator("[data-testid=ad-row]").nth(1).getAttribute("data-status") === "waiting", "admin: P1 is shown first, P2 waits in line");
    await o.goto(`${B}/admin/ads?tab=new`);
    check(await o.inputValue("[data-testid=ad-priority]") === "3", "a new ad is offered the next free priority (3)");
    await addAd(o, { title: `Zero ${RUN}`, file: { name: "z.gif", mimeType: "image/gif", buffer: GIF }, order: 0 });
    check(sql(`select count(*) from site_ads where title = 'Zero ${RUN}'`) === "0", "priority must be 1 or more");

    // ---- visitors see them on the right of the top banner
    await v.goto(`${B}/`);
    await v.waitForSelector("[data-testid=hero-ads]");
    const box = await v.locator("[data-testid=hero-ads]").boundingBox();
    const h1 = await v.locator("[data-testid=home-hero] h1").boundingBox();
    check(box && h1 && box.x > h1.x + 400, "desktop: the ad box is on the right side of the banner");
    check(await v.locator("[data-testid=hero-ad]").getAttribute("data-kind") === "video", "priority 1 (the video) shows first");
    check(await v.locator("[data-testid=hero-ad-video]").evaluate((el) => el.muted) === true, "the video starts muted (browsers block sound on autoplay)");
    await v.click("[data-testid=hero-ad-sound]");
    check(await v.locator("[data-testid=hero-ad-video]").evaluate((el) => el.muted) === false, "the speaker button turns the sound on");
    check(await v.locator("[data-testid=hero-ad-link]").getAttribute("href") === "/shop", "the ad links where the admin chose");
    // Closing: nothing for two minutes, then the next ad by priority.
    await v.click("[data-testid=hero-ad-close]");
    check(await v.locator("[data-testid=hero-ads]").count() === 0, "the visitor can close the ad");
    const wait = await v.evaluate(() => JSON.parse(localStorage.getItem("abiye.ads")).until - Date.now());
    check(wait > 110000 && wait <= 120000, "the next ad is due two minutes later");
    await v.reload();
    await v.waitForSelector("[data-testid=home-hero]");
    check(await v.locator("[data-testid=hero-ads]").count() === 0, "still closed after reloading the page within the two minutes");
    // Fast-forward the two minutes.
    await v.evaluate(() => { const s = JSON.parse(localStorage.getItem("abiye.ads")); s.until = Date.now() + 1000; localStorage.setItem("abiye.ads", JSON.stringify(s)); window.dispatchEvent(new Event("abiye-ads")); });
    await v.waitForSelector("[data-testid=hero-ads]", { timeout: 5000 });
    check(await v.locator("[data-testid=hero-ad]").getAttribute("data-kind") === "gif", "after the wait, priority 2 (the GIF) appears by itself");
    const ext = v.locator("[data-testid=hero-ad-link]");
    check(await ext.getAttribute("target") === "_blank" && (await ext.getAttribute("rel")).includes("sponsored"), "an outside link opens in a new tab (sponsored)");

    await v.click("[data-testid=hero-ad-close]");
    await v.evaluate(() => { const s = JSON.parse(localStorage.getItem("abiye.ads")); s.until = 0; localStorage.setItem("abiye.ads", JSON.stringify(s)); });
    await v.reload();
    await v.waitForSelector("[data-testid=hero-ads]");
    check(await v.locator("[data-testid=hero-ad]").getAttribute("data-kind") === "video", "after the last ad was closed, priority 1 comes back");
    await v.evaluate(() => localStorage.removeItem("abiye.ads"));
    // P1 ends: P2 takes over.
    sql(`update site_ads set ends_at = now() - interval '1 minute' where title = 'Video ${RUN}'`);
    await v.reload();
    await v.waitForSelector("[data-testid=hero-ads]");
    check(await v.locator("[data-testid=hero-ad]").getAttribute("data-kind") === "gif", "when priority 1 ends, priority 2 shows first");
    await o.goto(`${B}/admin/ads`);
    check(await o.locator(`[data-testid=ad-row]:has-text("Video ${RUN}")`).getAttribute("data-status") === "off"
      && await o.locator(`[data-testid=ad-row]:has-text("Gif ${RUN}")`).getAttribute("data-status") === "first", "admin: the ended ad shows Ended, P2 is now shown first");
    sql(`update site_ads set ends_at = null where title = 'Video ${RUN}'`);

    // phone: the ad box sits under the buttons
    const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true })).newPage();
    await p.goto(`${B}/`);
    await p.waitForSelector("[data-testid=hero-ads]");
    const pb = await p.locator("[data-testid=hero-ads]").boundingBox();
    const btn = await p.locator("[data-testid=home-signin]").boundingBox();
    check(pb && btn && pb.y > btn.y && pb.x >= 0 && pb.x + pb.width <= 390, "phone: the ad box is below the buttons and fits the screen");

    // ---- hide / delete
    await o.goto(`${B}/admin/ads`);
    await o.locator(`[data-testid=ad-row]:has-text("Video ${RUN}") button:has-text('Hide')`).click();
    await toast(o, "The ad is hidden");
    await v.goto(`${B}/`);
    check(await v.locator("[data-testid=hero-ad]").getAttribute("data-kind") === "gif", "a hidden ad is no longer shown");
    const gifPath = sql(`select media_path from site_ads where title = 'Gif ${RUN}'`);
    o.once("dialog", (d) => d.accept());
    await o.locator(`[data-testid=ad-row]:has-text("Gif ${RUN}") button:has-text('Delete')`).click();
    await toast(o, "Advertisement deleted");
    check(sql(`select count(*) from storage.objects where bucket_id = 'site-ads' and name = '${gifPath}'`) === "0", "deleting an ad deletes its file");

    // ---- visitor Fiki
    await v.goto(`${B}/kb`);
    check(await v.locator("[data-testid=visitor-fiki]").count() === 1 && await v.locator("[data-testid=support-chat-open][data-floating=true]").count() === 1,
      "help centre: only the Fiki button in the corner");
    await openChat(v);
    await ask(v, "How do I pay for my order?");
    check(await v.locator("[data-testid=support-chat-answer]").count() >= 1, "Fiki answers a visitor from the public articles");
    check(await stage(v) === "followup", "then asks if there is anything else");
    await v.click("[data-testid=chat-not-helped]");
    check(await stage(v) === "noanswer" && await v.locator("[data-testid=chat-visitor-signin]").count() === 1 && await v.locator("[data-testid=chat-ticket]").count() === 0,
      "didn't help: sign in / contact us — no ticket for visitors");
    check((await v.locator("[data-testid=chat-visitor-signin]").getAttribute("href")).startsWith("/account/login"), "sign-in link goes to the sign-in page");
    await v.click("[data-testid=chat-yes]");
    await ask(v, "qwzx blorf vexnap");
    check(await stage(v) === "noanswer" && await v.locator("[data-testid=chat-visitor-contact]").count() === 1, "no answer: sign in or contact us");
    check(await v.locator("[data-testid=support-form-toggle]").count() === 0 && await v.locator("[data-testid=support-chat][data-stage=ticket]").count() === 0, "visitors never get the ticket form or ticket steps");
    check(Number(sql("select count(*) from fikir_conversations")) === convBefore, "visitor chats are not stored");
    // The one ticket a visitor can send: a technical issue (name, email or phone, what happened).
    await v.click("[data-testid=chat-visitor-report]");
    check(await stage(v) === "report" && await v.locator("[data-testid=visitor-report-form]").count() === 1, "visitor: 'Report a technical issue' opens a short form");
    await v.fill("[data-testid=visitor-report-name]", "Visitor Tester");
    await v.fill("[data-testid=visitor-report-contact]", "0911 22 33 77");
    await v.fill("[data-testid=visitor-report-details]", "short");
    await v.click("[data-testid=visitor-report-send]");
    await v.waitForSelector("[data-testid=visitor-report-error]");
    check(await stage(v) === "report", "too short: asked to describe it, nothing sent");
    await v.fill("[data-testid=visitor-report-details]", `The checkout button does nothing ${RUN}`);
    await v.click("[data-testid=visitor-report-send]");
    await v.waitForFunction(() => document.querySelector("[data-testid=support-chat]")?.getAttribute("data-stage") === "done", null, { timeout: 15000 });
    const vt = sql(`select ticket_number || '|' || source || '|' || category || '|' || visitor_contact || '|' || replace(details, E'\n', ' ') from support_tickets where details like '%${RUN}%'`).split("|");
    check(vt[1] === "visitor" && vt[2] === "technical" && vt[3] === "+251911223377" && vt[4].includes("Page: /"), "ticket saved: visitor, technical issue, phone normalised, page noted");
    check((await v.locator("[data-testid=support-chat-say]").last().innerText()).includes(vt[0]), "the visitor sees the ticket number");
    check(sql(`select count(*) from notifications_outbox where event_type = 'support_ticket' and payload ->> 'number' = '${vt[0]}' and payload::text not like '%911223377%' and payload::text not like '%Visitor Tester%'`) === "1",
      "support group told without the visitor's name or phone");
    await v.goto(`${B}/`);
    check(await v.locator("[data-testid=visitor-fiki] [data-testid=support-chat-open]").count() === 1, "visitors can ask Fiki on the main page");
    const fab = v.locator("[data-testid=visitor-fiki] [data-testid=support-chat-open]");
    check(await fab.getAttribute("data-floating") === "true" && await v.locator("[data-testid=visitor-fiki] [data-testid=support-chat-closed]").count() === 0,
      "main page: a small Ask Fiki button (no description card)");
    const at = async () => fab.boundingBox();
    const f1 = await at();
    await v.mouse.wheel(0, 2500);
    await v.waitForTimeout(400);
    const f2 = await at();
    check(f1 && f2 && f1.y === f2.y && f1.x === f2.x && f2.x + f2.width > 1280 - 60 && f2.y + f2.height > 900 - 60, "main page: the button stays in the bottom-right corner while scrolling");
    const pf = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true })).newPage();
    await pf.goto(`${B}/`);
    const pfb = await pf.locator("[data-testid=visitor-fiki] [data-testid=support-chat-open]").boundingBox();
    check(pfb && pfb.x + pfb.width <= 390 && pfb.y + pfb.height <= 844 && pfb.y > 700, "phone: the Ask Fiki button sits in the bottom corner");
    await openChat(v);
    check(!(await v.locator("[data-testid=support-chat-messages]").innerText()).toLowerCase().includes("ticket"), "the visitor greeting does not promise a ticket");
    await ask(v, "How do I pay for my order?");
    check(await v.locator("[data-testid=support-chat-answer]").count() >= 1, "main page: Fiki answers a visitor");
    const panel = await v.locator("[data-testid=support-chat]").boundingBox();
    check(panel && panel.x + panel.width <= 1280 && panel.y + panel.height <= 900 && panel.y > 0, "main page: the chat opens as a panel in the corner, fully on screen");
    await v.click("[data-testid=support-chat-close]");
    check(await fab.count() === 1, "closing the panel brings the button back");
    for (const path of ["/contact", "/about", "/kb/paying", "/products/sample-oud-perfume-100ml"]) {
      await v.goto(`${B}${path}`);
      check(await v.locator("[data-testid=visitor-fiki]").count() === 1 && await v.locator("[data-testid=visitor-fiki] [data-testid=support-chat-open]").getAttribute("data-floating") === "true"
        && await v.locator("[data-testid=support-chat-closed]").count() === 0, `${path}: only the Fiki button in the corner, no Fiki box on the page`);
    }
    // Signed-in customers use Help & support instead.
    const c = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await loginCustomer(c, B, custEmail, "AdsE2E2026xxyy", "/kb");
    await c.goto(`${B}/kb`);
    check(await c.locator("[data-testid=visitor-fiki]").count() === 0, "signed-in customers do not get the visitor chat");
    await c.goto(`${B}/`);
    check(await c.locator("[data-testid=hero-ads]").count() === 0, "signed-in customers: no top banner, no ads");
    check(await c.locator("[data-testid=visitor-fiki]").count() === 0, "signed-in customers: no visitor chat on the main page");
    // Fiki switched off: no visitor chat.
    sql("update fikir_settings set enabled = false");
    await v.goto(`${B}/kb`);
    check(await v.locator("[data-testid=visitor-fiki]").count() === 0, "Fiki off: no visitor chat");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    sql("update fikir_settings set enabled = true; delete from site_ads where true");
    await b.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
