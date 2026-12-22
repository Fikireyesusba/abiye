/**
 * News (0171): Admin → News (news.manage) writes posts with a cover, photos, a video file and a YouTube link;
 * visitors who are not signed in see the latest posts on the home page, the News page lists them, and a post opens
 * its full page. Drafts and scheduled posts stay hidden; Hide / Delete take a post away (Delete also removes its files).
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/news.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { adminLogin } = require("./_admin.cjs");
const { ensureCustomer, loginCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
let START = "now()";
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 60000 });

// Real files: a picture and a short video made with ffmpeg when it is installed (else a PNG and the start of an MP4).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "news-"));
let COVER = { name: "cover.png", mimeType: "image/png", buffer: fs.readFileSync("public/icons/icon-512.png") };
let PHOTO = { name: "photo.png", mimeType: "image/png", buffer: fs.readFileSync("public/icons/icon-192.png") };
let VIDEO = { name: "clip.mp4", mimeType: "video/mp4", buffer: Buffer.concat([Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, 0x69, 0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f, 0x32]), Buffer.alloc(4000)]) };
try {
  execSync(`ffmpeg -loglevel error -y -f lavfi -i "gradients=s=1280x720:c0=0x0b4127:c1=0xd4a23c:x0=0:y0=0:x1=1280:y1=720" -frames:v 1 ${tmp}/cover.jpg`);
  execSync(`ffmpeg -loglevel error -y -f lavfi -i testsrc2=s=640x360:d=2 -pix_fmt yuv420p -movflags +faststart ${tmp}/clip.mp4`);
  COVER = { name: "cover.jpg", mimeType: "image/jpeg", buffer: fs.readFileSync(`${tmp}/cover.jpg`) };
  VIDEO = { name: "clip.mp4", mimeType: "video/mp4", buffer: fs.readFileSync(`${tmp}/clip.mp4`) };
} catch { /* fall back to the built-in files */ }
const FAKE = { name: "fake.jpg", mimeType: "image/jpeg", buffer: Buffer.from("<html><script>alert(1)</script></html>".padEnd(300, " ")) };

async function writeNews(page, { title, summary, body, cover = COVER, photos = [], video, youtube, when, publish = true }) {
  await page.goto(`${B}/admin/news?tab=new`);
  await page.fill("[data-testid=news-title]", title);
  await page.fill("[data-testid=news-summary]", summary);
  await page.fill("[data-testid=news-body]", body);
  await page.setInputFiles("[data-testid=news-cover]", cover);
  if (photos.length) await page.setInputFiles("[data-testid=news-photos]", photos);
  if (video) await page.setInputFiles("[data-testid=news-video]", video);
  if (youtube) await page.fill("[data-testid=news-youtube]", youtube);
  if (when) await page.fill("input[name=published_at]", when);
  if (!publish) await page.uncheck("[data-testid=news-published]");
  await page.click("button:has-text('Save news post')");
}

(async () => {
  const b = await chromium.launch();
  try {
    sql("delete from rate_limits where true");
    START = sql("select now()");
    const o = await (await b.newContext()).newPage();
    await adminLogin(o, B, OWNER.email, OWNER.password);
    check((await o.goto(`${B}/admin/news`)).ok() && await o.locator("nav a[href='/admin/news']").count() >= 1, "Admin → News in the menu (Super Admin has news.manage)");

    // A fake picture is refused and its upload removed again.
    const before = Number(sql("select count(*) from storage.objects where bucket_id = 'site-news'"));
    await writeNews(o, { title: `Fake ${RUN}`, summary: "A file that is not a picture.", body: "This upload pretends to be a JPG picture.", cover: FAKE });
    await toast(o, "not a real picture");
    check(Number(sql("select count(*) from storage.objects where bucket_id = 'site-news'")) === before && sql(`select count(*) from news_posts where title_en = 'Fake ${RUN}'`) === "0",
      "a fake picture is refused and its upload deleted");

    // The main post: cover, two photos, a video file and a YouTube link.
    const title = `Grand opening ${RUN}`;
    await writeNews(o, { title, summary: "Our new pick-up point in Bole opens this Saturday.", body: `Join us on Saturday for the opening of our new pick-up point.\n\nThere will be offers all day ${RUN}.`,
      photos: [PHOTO, { ...PHOTO, name: "photo2.png" }], video: VIDEO, youtube: "https://youtu.be/dQw4w9WgXcQ" });
    await toast(o, "News post published.");
    const row = sql(`select slug || '|' || cardinality(gallery) || '|' || (video_path is not null) || '|' || video_url from news_posts where title_en = '${title}'`).split("|");
    const slug = row[0];
    check(/^grand-opening-[a-z0-9]+-[0-9a-f]{6}$/.test(slug) && row[1] === "2" && row[2] === "true" && row[3] === "https://youtu.be/dQw4w9WgXcQ",
      `saved with its address, 2 photos, the video and the YouTube link (${row.join(" | ")})`);
    // A draft and a scheduled post: not for visitors.
    await writeNews(o, { title: `Draft ${RUN}`, summary: "Still being written by the team.", body: "This draft is not ready for visitors yet.", publish: false });
    await toast(o, "saved as a draft");
    await writeNews(o, { title: `Tomorrow ${RUN}`, summary: "This one goes live tomorrow.", body: "This scheduled post appears by itself tomorrow.", when: new Date(Date.now() + 864e5).toLocaleDateString("en-GB").replace(/\//g, ".") + " 09:00" });
    await toast(o, "News post published.");
    await o.goto(`${B}/admin/news`);
    const statuses = await o.locator("[data-testid=news-row]").evaluateAll((els) => els.map((e) => `${e.querySelector("[data-testid=news-row-title]")?.textContent}:${e.getAttribute("data-status")}`));
    check(statuses.includes(`${title}:live`) && statuses.includes(`Draft ${RUN}:draft`) && statuses.includes(`Tomorrow ${RUN}:scheduled`), "admin list: Published, Draft and Scheduled");

    // Visitor (not signed in): home strip, News page, full post.
    const v = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await v.goto(`${B}/`);
    const home = await v.locator("[data-testid=home-news]").innerText().catch(() => "");
    check(home.includes(title) && !home.includes(`Draft ${RUN}`) && !home.includes(`Tomorrow ${RUN}`), "home page: Latest news for visitors (no draft, no scheduled post)");
    check(await v.locator("[data-testid=visitor-nav] a[href='/news']").count() >= 1, "News in the visitors' top bar");
    await v.locator(`[data-testid=home-news] [data-testid=news-card]:has-text("${title}")`).click();
    await v.waitForURL(`**/news/${slug}`);
    check((await v.locator("[data-testid=news-post-title]").innerText()) === title, "tapping a card opens the full news page");
    const body = await v.locator("[data-testid=news-post-body] p").allInnerTexts();
    check(body.length === 2 && body[1].includes(RUN), "full text in paragraphs");
    check(await v.locator("[data-testid=news-post-photos] li").count() === 2, "the photos are shown");
    check(await v.locator("[data-testid=news-post-video]").count() === 1, "the uploaded video plays on the page");
    check((await v.locator("[data-testid=news-post-youtube]").getAttribute("src")) === "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ", "the YouTube video is embedded (privacy-enhanced player)");
    const csp = (await v.goto(`${B}/news/${slug}`)).headers()["content-security-policy"] ?? "";
    check(/frame-src https:\/\/www\.youtube-nocookie\.com(;|$)/.test(csp), "security policy allows only the YouTube player as a frame");
    await v.goto(`${B}/news`);
    const list = await v.locator("[data-testid=news-cards]").innerText();
    check(list.includes(title) && !list.includes(`Draft ${RUN}`), "News page lists the published posts");
    check((await v.goto(`${B}/news/${sql(`select slug from news_posts where title_en = 'Draft ${RUN}'`)}`)).status() === 404, "a draft's address shows Not found");

    // Amharic: falls back to English when no Amharic text was written.
    const langs = sql("select coalesce((select value::text from website_settings where key = 'languages'), '')");
    sql(`insert into website_settings (key, value) values ('languages', '{"customer": true, "courier": false, "shop": false}') on conflict (key) do update set value = excluded.value`);
    await v.context().addCookies([{ name: "NEXT_LOCALE", value: "am", url: B }]);
    await v.goto(`${B}/news/${slug}`);
    check((await v.locator("[data-testid=news-post-title]").innerText()) === title && (await v.locator("main").innerText()).includes("ሁሉም ዜናዎች"), "Amharic page: Amharic labels, English text when there is no Amharic version");
    await v.context().clearCookies();
    sql(langs ? `update website_settings set value = '${langs}'::jsonb where key = 'languages'` : "delete from website_settings where key = 'languages'");

    // Signed-in customers: no home strip, but the page still opens.
    const email = `news-${RUN}@example.com`;
    await ensureCustomer(email, "NewsE2E2026x");
    const c = await (await b.newContext()).newPage();
    await loginCustomer(c, B, email, "NewsE2E2026x", "/");
    await c.goto(`${B}/`);
    check(await c.locator("[data-testid=home-news]").count() === 0, "signed-in customers: no news strip on the home page");

    // Hide, then delete (its files are removed too).
    const id = sql(`select id from news_posts where slug = '${slug}'`);
    await o.goto(`${B}/admin/news`);
    await o.locator(`[data-testid=news-row]:has-text("${title}") button:has-text('Hide')`).click();
    await toast(o, "Hidden from the website.");
    check((await v.goto(`${B}/news/${slug}`)).status() === 404, "hidden post: gone for visitors");
    const files = Number(sql(`select count(*) from storage.objects where bucket_id = 'site-news' and name in (select unnest(array[cover_path, video_path] || gallery) from news_posts where id = '${id}')`));
    o.once("dialog", (d) => d.accept());
    await o.locator(`[data-testid=news-row]:has-text("${title}") button:has-text('Delete')`).click();
    await toast(o, "News post deleted.");
    check(files === 4 && sql(`select count(*) from news_posts where id = '${id}'`) === "0", `deleted with its ${files} files`);
    const orphans = Number(sql(`select count(*) from storage.objects o where bucket_id = 'site-news' and created_at >= '${START}'
      and not exists (select 1 from news_posts n where o.name = any(array[n.cover_path, n.video_path] || n.gallery))`));
    check(orphans === 0, `no files left behind (refused, replaced or deleted posts): ${orphans}`);
  } catch (e) {
    check(false, `crashed: ${String(e.stack ?? e).slice(0, 600)}`);
  } finally {
    // Clean up: this run's posts and their files (Storage API with the local secret key).
    const left = sql(`select coalesce(string_agg(p, ','), '') from news_posts n, unnest(array[n.cover_path, n.video_path] || n.gallery) p where n.title_en like '%${RUN}' and p is not null`);
    if (left) await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/site-news`, { method: "DELETE",
      headers: { apikey: process.env.SUPABASE_SECRET_KEY, authorization: `Bearer ${process.env.SUPABASE_SECRET_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ prefixes: left.split(",") }) }).catch(() => {});
    sql(`delete from news_posts where title_en like '%${RUN}'`);
    await b.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(failed ? `\n${failed} FAILED` : `\nall ${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
