/**
 * Careers (0172) and the footer contact icons.
 *   HR portal → Careers (careers.manage; moved from the admin portal) posts jobs and sets the Careers page background (picture or looping video);
 *   visitors search and filter the open jobs, open a job and Apply. The footer shows contact icons only; tapping one
 *   shows the number / address with Call, Copy or Open.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/careers.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { adminLogin, hrLogin } = require("./_admin.cjs");
const { ensureCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 60000 });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "careers-"));
let VIDEO = { name: "bg.mp4", mimeType: "video/mp4", buffer: Buffer.concat([Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, 0x69, 0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f, 0x32]), Buffer.alloc(4000)]) };
try {
  execSync(`ffmpeg -loglevel error -y -f lavfi -i testsrc2=s=640x360:d=2 -pix_fmt yuv420p -an -movflags +faststart ${tmp}/bg.mp4`);
  VIDEO = { name: "bg.mp4", mimeType: "video/mp4", buffer: fs.readFileSync(`${tmp}/bg.mp4`) };
} catch { /* the start of an MP4 is enough for the checks */ }
const PICTURE = { name: "bg.png", mimeType: "image/png", buffer: fs.readFileSync("public/icons/icon-512.png") };
const FAKE = { name: "bg.mp4", mimeType: "video/mp4", buffer: Buffer.from("<html><script>alert(1)</script></html>".padEnd(400, " ")) };

async function postJob(page, { title, department, location, type = "full_time", description, about, email, url, publish = true }) {
  await page.goto(`${B}/hr/careers?tab=new`);
  await page.fill("[data-testid=job-title]", title);
  await page.fill("[data-testid=job-department]", department);
  await page.fill("[data-testid=job-location]", location);
  await page.selectOption("[data-testid=job-type]", type);
  await page.fill("[data-testid=job-description]", description);
  await page.fill("[data-testid=job-about]", about ?? "");
  if (email) await page.fill("[data-testid=job-email]", email);
  if (url) await page.fill("[data-testid=job-url]", url);
  if (!publish) await page.uncheck("[data-testid=job-published]");
  await page.click("button:has-text('Save job opening')");
}

(async () => {
  const b = await chromium.launch();
  const before = sql("select row_to_json(p)::text from careers_page p");
  const objectsBefore = sql("select coalesce(string_agg(name, ','), '') from storage.objects where bucket_id = 'site-careers'");
  try {
    sql("delete from rate_limits where true");
    const o = await (await b.newContext()).newPage();
    await hrLogin(o, B, OWNER.email, OWNER.password);
    check((await o.goto(`${B}/hr/careers`)).ok() && await o.locator("header a[href='/hr/careers']").count() >= 1, "HR portal → Careers in the menu (Super Admin has careers.manage)");
    // The admin portal no longer has Careers; old links open the HR portal.
    const ad = await (await b.newContext()).newPage();
    await adminLogin(ad, B, OWNER.email, OWNER.password);
    check(await ad.locator("nav a[href='/admin/careers']").count() === 0, "admin portal menu: no Careers");
    await ad.goto(`${B}/admin/careers?tab=page`);
    check(/\/hr\/careers|next=%2Fhr|next=\/hr/.test(ad.url()), "old admin address goes to the HR portal");

    // Only careers.manage opens it: a staff member without it sees nothing; one with only careers.manage sees Careers.
    const role = sql(`insert into admin_roles (key, name, audience) values ('careers_test_${RUN.replace(/[0-9]/g, (d) => "abcdefghij"[d])}', 'Careers e2e ${RUN}', 'staff') returning id`);
    sql(`insert into role_permissions (role_id, permission_key, access) values (${role}, 'careers.manage', 'edit')`);
    const mk = async (kind, roleSql) => {
      const mail = `careers-${kind}-${RUN}@example.com`;
      const id = await ensureCustomer(mail, "CareersE2E2026x");
      sql(`insert into profiles (id, full_name, role_id) values ('${id}', 'Careers ${kind} ${RUN}', ${roleSql})
           on conflict (id) do update set role_id = excluded.role_id, is_active = true`);
      return mail;
    };
    const plain = await mk("plain", "(select id from admin_roles where key = 'staff')");
    const recruiter = await mk("recruiter", role);
    const sp = await (await b.newContext()).newPage();
    await hrLogin(sp, B, plain, "CareersE2E2026x");
    const r404 = await sp.goto(`${B}/hr/careers`);
    check(await sp.locator("[data-testid=job-list]").count() === 0 && await sp.locator("header a[href='/hr/careers']").count() === 0 && (r404.status() === 404 || await sp.locator("[data-testid=hr-no-access]").count() === 1),
      "staff without careers.manage: no Careers page or menu item");
    const rp = await (await b.newContext()).newPage();
    await hrLogin(rp, B, recruiter, "CareersE2E2026x");
    await rp.goto(`${B}/hr`);
    await rp.waitForURL(/\/hr\/(careers|me)/); // their own pages if they have an employee record, otherwise Careers
    await rp.goto(`${B}/hr/careers`);
    check(await rp.locator("[data-testid=job-list]").count() === 1 && await rp.locator("header a[href='/hr/careers']").count() >= 1 && await rp.locator("header a[href='/hr/employees/new']").count() === 0,
      "only careers.manage: Careers in the HR portal, no HR pages");
    sql(`update profiles set role_id = (select id from admin_roles where key = 'staff'), is_active = false where role_id = ${role} or full_name like 'Careers % ${RUN}'`);
    sql(`delete from role_permissions where role_id = ${role}; delete from admin_roles where id = ${role}`);

    // Jobs: one with an email, one with a link, a draft.
    await postJob(o, { title: `Delivery courier ${RUN}`, department: `Operations ${RUN}`, location: "Addis Ababa (Bole)",
      description: `Bring orders to our pick-up points ${RUN}.\n\nWhat you will do:\n- Pick up orders\n- Hand over with the PIN`, about: "Abiye is a small, fast-growing team in Addis Ababa.", email: "jobs@example.com" });
    await toast(o, "Job opening published.");
    await postJob(o, { title: `Frontend developer ${RUN}`, department: `Engineering ${RUN}`, location: "Remote", type: "contract",
      description: "Build the Abiye website with Next.js and TypeScript.", url: "https://forms.example.com/apply" });
    await toast(o, "Job opening published.");
    await postJob(o, { title: `Secret role ${RUN}`, department: `Engineering ${RUN}`, location: "Remote", description: "This one is still a draft for the team.", publish: false });
    await toast(o, "saved as a draft");
    await postJob(o, { title: `Bad link ${RUN}`, department: "Ops", location: "Remote", description: "This job has a broken application link.", url: "http://not-https.example.com" });
    await o.waitForTimeout(1500);
    check(sql(`select count(*) from job_posts where title = 'Bad link ${RUN}'`) === "0", "an http:// application link is refused");
    const slug = sql(`select slug from job_posts where title = 'Delivery courier ${RUN}'`);
    check(/^delivery-courier-[a-z0-9]+-[0-9a-f]{6}$/.test(slug), `job address from the title (${slug})`);
    await o.goto(`${B}/hr/careers`);
    const states = await o.locator("[data-testid=job-row]").evaluateAll((els) => els.map((e) => `${e.querySelector("[data-testid=job-row-title]")?.textContent}:${e.getAttribute("data-status")}`));
    check(states.includes(`Delivery courier ${RUN}:open`) && states.includes(`Secret role ${RUN}:draft`), "admin list: Open and Draft");

    // The page: a fake video is refused; a real video becomes the background.
    await o.goto(`${B}/hr/careers?tab=page`);
    await o.locator("form:has([data-testid=careers-heading]) [data-testid=edit-unlock]").click();
    await o.fill("[data-testid=careers-heading]", `Work with us ${RUN}`);
    await o.setInputFiles("[data-testid=careers-hero]", FAKE);
    await o.click("button:has-text('Save Careers page')");
    await toast(o, "not a real MP4");
    check(sql("select coalesce(string_agg(name, ','), '') from storage.objects where bucket_id = 'site-careers'") === objectsBefore, "a fake video is refused and its upload deleted");
    await o.goto(`${B}/hr/careers?tab=page`);
    await o.locator("form:has([data-testid=careers-heading]) [data-testid=edit-unlock]").click();
    await o.fill("[data-testid=careers-heading]", `Work with us ${RUN}`);
    await o.setInputFiles("[data-testid=careers-hero]", VIDEO);
    await o.click("button:has-text('Save Careers page')");
    await toast(o, "Careers page saved.");
    check(/^careers\/[0-9a-f-]{36}\.mp4$/.test(sql("select hero_path from careers_page")), "background video saved");

    // Visitor.
    const v = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await v.goto(`${B}/`);
    check(await v.locator("header [data-testid=visitor-nav] a[href='/careers']").count() >= 1, "Careers in the visitors' top bar");
    await v.goto(`${B}/careers`);
    check((await v.locator("[data-testid=careers-heading]").innerText()) === `Work with us ${RUN}`, "Careers page heading from the admin");
    check(await v.locator("[data-testid=careers-hero]").getAttribute("data-bg") === "video" && await v.locator("[data-testid=careers-hero-video][autoplay][muted][loop]").count() === 1,
      "background: looping, muted video");
    const list = await v.locator("[data-testid=job-cards]").innerText();
    check(list.includes(`Delivery courier ${RUN}`) && list.includes(`Frontend developer ${RUN}`) && !list.includes(`Secret role ${RUN}`), "open jobs listed; the draft is not");
    await v.fill("[data-testid=careers-q]", `typescript`);
    await v.selectOption("[data-testid=careers-department]", `Engineering ${RUN}`);
    await v.click("[data-testid=careers-search] button[type=submit]");
    await v.waitForURL(/q=typescript/);
    const found = await v.locator("[data-testid=job-card]").allInnerTexts();
    check(found.length === 1 && found[0].includes(`Frontend developer ${RUN}`), "search + department filter find the right job");
    await v.goto(`${B}/careers?q=zzzz-${RUN}`);
    check(await v.locator("[data-testid=careers-empty]").count() === 1, "no match: a friendly empty message");
    await v.goto(`${B}/careers?q=${RUN}`);
    await v.locator(`[data-testid=job-card]:has-text("Delivery courier ${RUN}")`).click();
    await v.waitForURL(`**/careers/${slug}`);
    check((await v.locator("[data-testid=job-title]").innerText()) === `Delivery courier ${RUN}`, "a job opens its own page");
    check(await v.locator("[data-testid=job-page] ul li").filter({ hasText: "Hand over with the PIN" }).count() === 1, "lines starting with - become a list");
    check((await v.locator("[data-testid=job-about]").innerText()).includes("fast-growing team"), "About us shown");
    check((await v.locator("[data-testid=job-apply]").first().getAttribute("href")) === `mailto:jobs@example.com?subject=${encodeURIComponent(`Application: Delivery courier ${RUN}`)}`, "Apply: email with the job title");
    const ld = JSON.parse(await v.locator("script[type='application/ld+json']").first().innerText());
    check(ld["@type"] === "JobPosting" && ld.title === `Delivery courier ${RUN}`, "job details for search engines (JobPosting)");
    const dev = sql(`select slug from job_posts where title = 'Frontend developer ${RUN}'`);
    await v.goto(`${B}/careers/${dev}`);
    check((await v.locator("[data-testid=job-apply]").first().getAttribute("href")) === "https://forms.example.com/apply" && (await v.locator("[data-testid=job-apply]").first().getAttribute("target")) === "_blank", "Apply: the application link in a new tab");
    check((await v.goto(`${B}/careers/${sql(`select slug from job_posts where title = 'Secret role ${RUN}'`)}`)).status() === 404, "a draft's address shows Not found");
    sql(`update job_posts set closes_on = (now() at time zone 'Europe/Warsaw')::date - 1 where slug = '${dev}'`);
    check((await v.goto(`${B}/careers/${dev}`)).status() === 404, "a job after its closing day is gone");

    // Footer: icons only; a card with the value and an action.
    await v.goto(`${B}/`);
    const footer = await v.locator("[data-testid=footer-links]").innerText();
    const contact = JSON.parse(sql("select value::text from website_settings where key = 'contact'"));
    check(!footer.includes(contact.email) && !footer.includes(contact.address.en), "footer shows no email address or street address as text");
    await v.locator("[data-testid=footer-contact] button[data-key=phone]").click();
    const card = v.locator("[data-testid=footer-contact-card]");
    check((await card.locator("[data-testid=footer-contact-action]").getAttribute("href"))?.startsWith("tel:+251") && /\d/.test(await card.locator("[data-testid=footer-contact-value]").innerText()),
      "phone icon: shows the number with Call");
    await v.locator("[data-testid=footer-contact] button[data-key=email]").click();
    check((await card.locator("[data-testid=footer-contact-value]").innerText()) === contact.email && (await card.locator("[data-testid=footer-contact-action]").getAttribute("href")) === `mailto:${contact.email}`,
      "email icon: shows the address with Send email");
    await v.locator("[data-testid=footer-contact] button[data-key=address]").click();
    check((await card.locator("[data-testid=footer-contact-action]").getAttribute("href"))?.startsWith("https://www.google.com/maps/") || !!contact.map_url, "address icon: Open map");
    await v.keyboard.press("Escape");
    check(await card.count() === 0, "Escape closes the card");
    await v.locator("[data-testid=footer-contact] button[data-key=hours]").click();
    await v.mouse.click(5, 5);
    check(await card.count() === 0, "tapping elsewhere closes the card");
    check(await v.locator("[data-testid=footer-links] a[href='/careers']").count() === 1, "footer links Careers");

    // Phone: five menu items fit, nothing scrolls sideways.
    const ph = await (await b.newContext({ viewport: { width: 360, height: 800 } })).newPage();
    await ph.goto(`${B}/careers`);
    const items = await ph.locator("header [data-testid=visitor-nav]:visible a").count();
    check(items === 5 && await ph.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "phone: 5 menu items, no sideways scroll");

    // Delete.
    await o.goto(`${B}/hr/careers`);
    o.once("dialog", (d) => d.accept());
    await o.locator(`[data-testid=job-row]:has-text("Delivery courier ${RUN}") button:has-text('Delete')`).click();
    await toast(o, "Job opening deleted.");
    check(sql(`select count(*) from job_posts where slug = '${slug}'`) === "0", "job deleted");
  } catch (e) {
    check(false, `crashed: ${String(e.stack ?? e).slice(0, 600)}`);
  } finally {
    // Clean up: this run's jobs, the page as it was, and the files this run uploaded.
    sql(`delete from job_posts where title like '%${RUN}'`);
    const p = JSON.parse(before);
    sql(`update careers_page set heading = ${p.heading ? `'${p.heading.replace(/'/g, "''")}'` : "heading"}, intro = ${p.intro ? `'${p.intro.replace(/'/g, "''")}'` : "null"},
      hero_path = ${p.hero_path ? `'${p.hero_path}'` : "null"}, hero_poster = ${p.hero_poster ? `'${p.hero_poster}'` : "null"} where id`);
    const keep = new Set(objectsBefore.split(",").filter(Boolean));
    const extra = sql("select coalesce(string_agg(name, ','), '') from storage.objects where bucket_id = 'site-careers'").split(",").filter((n) => n && !keep.has(n));
    if (extra.length) await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/site-careers`, { method: "DELETE",
      headers: { apikey: process.env.SUPABASE_SECRET_KEY, authorization: `Bearer ${process.env.SUPABASE_SECRET_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ prefixes: extra }) }).catch(() => {});
    await b.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(failed ? `\n${failed} FAILED` : `\nall ${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
