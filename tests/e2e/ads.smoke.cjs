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
    await addAd(o, { title: `Video ${RUN}`, file: { name: "promo.mp4", mimeType: "video/mp4", buffer: MP4 }, link: "/shop", order: 0 });
    await toast(o, "Advertisement added");
    check(sql(`select kind from site_ads where title = 'Video ${RUN}'`) === "video", "a video ad is saved as a video");
    await addAd(o, { title: `Gif ${RUN}`, file: { name: "moving.gif", mimeType: "image/gif", buffer: GIF }, link: "https://example.com/sale", order: 1 });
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

    // ---- visitors see them on the right of the top banner
    await v.goto(`${B}/`);
    await v.waitForSelector("[data-testid=hero-ads]");
    const box = await v.locator("[data-testid=hero-ads]").boundingBox();
    const h1 = await v.locator("[data-testid=home-hero] h1").boundingBox();
    check(box && h1 && box.x > h1.x + 400, "desktop: the ad box is on the right side of the banner");
    check(await v.locator("[data-testid=hero-ad]").getAttribute("data-kind") === "video", "the first ad (order 0) is the video");
    check(await v.locator("[data-testid=hero-ad-video]").evaluate((el) => el.muted) === true, "the video starts muted (browsers block sound on autoplay)");
    await v.click("[data-testid=hero-ad-sound]");
    check(await v.locator("[data-testid=hero-ad-video]").evaluate((el) => el.muted) === false, "the speaker button turns the sound on");
    check(await v.locator("[data-testid=hero-ad-link]").getAttribute("href") === "/shop", "the ad links where the admin chose");
    check(await v.locator("[data-testid=hero-ad-dots] button").count() === 2, "two ads: dots to switch");
    await v.locator("[data-testid=hero-ad-dots] button").nth(1).click();
    check(await v.locator("[data-testid=hero-ad]").getAttribute("data-kind") === "gif", "the GIF ad shows next");
    const ext = v.locator("[data-testid=hero-ad-link]");
    check(await ext.getAttribute("target") === "_blank" && (await ext.getAttribute("rel")).includes("sponsored"), "an outside link opens in a new tab (sponsored)");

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
    check(await v.locator("[data-testid=hero-ad]").getAttribute("data-kind") === "gif" && await v.locator("[data-testid=hero-ad-dots]").count() === 0, "a hidden ad is no longer shown");
    const gifPath = sql(`select media_path from site_ads where title = 'Gif ${RUN}'`);
    o.once("dialog", (d) => d.accept());
    await o.locator(`[data-testid=ad-row]:has-text("Gif ${RUN}") button:has-text('Delete')`).click();
    await toast(o, "Advertisement deleted");
    check(sql(`select count(*) from storage.objects where bucket_id = 'site-ads' and name = '${gifPath}'`) === "0", "deleting an ad deletes its file");

    // ---- visitor Fiki
    await v.goto(`${B}/kb`);
    check(await v.locator("[data-testid=visitor-fiki]").count() === 1, "visitors can ask Fiki on the help centre");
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
    await v.goto(`${B}/`);
    check(await v.locator("[data-testid=visitor-fiki] [data-testid=support-chat-open]").count() === 1, "visitors can ask Fiki on the main page");
    const fk = await v.locator("[data-testid=visitor-fiki]").boundingBox();
    const hero = await v.locator("[data-testid=home-hero]").boundingBox();
    check(fk && hero && fk.y > hero.y + hero.height - 1 && fk.y < hero.y + hero.height + 200, "main page: the Ask Fiki card sits right under the top banner");
    await openChat(v);
    await ask(v, "How do I pay for my order?");
    check(await v.locator("[data-testid=support-chat-answer]").count() >= 1, "main page: Fiki answers a visitor");
    for (const path of ["/contact", "/about"]) {
      await v.goto(`${B}${path}`);
      check(await v.locator("[data-testid=visitor-fiki] [data-testid=support-chat-open]").count() === 1, `visitors can ask Fiki on ${path}`);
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
