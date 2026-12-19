/**
 * Identity checks: live selfie + Fayda/passport. The person cannot open the files again; staff review them,
 * and once approved the selfie becomes the profile photo. Uses Chromium's fake camera.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/identity.smoke.cjs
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
const IMG = "public/icons/icon-512.png";

async function sendCheck(page, number) {
  await page.click("[data-testid=identity-camera]");
  await page.waitForFunction(() => { const v = document.querySelector("[data-testid=identity-video]"); return v && v.videoWidth > 0; }, null, { timeout: 15000 });
  await page.click("[data-testid=identity-take]");
  await page.waitForSelector("[data-testid=identity-selfie-preview]");
  await page.selectOption("[data-testid=identity-doc-type]", "fayda");
  await page.fill("[data-testid=identity-doc-number]", number);
  await page.setInputFiles("[data-testid=identity-front]", IMG);
  await page.setInputFiles("[data-testid=identity-back]", IMG);
  await page.click("[data-testid=identity-send]");
  await page.waitForSelector("[data-testid=identity-pending], [data-testid=identity-error]", { timeout: 20000 });
}

(async () => {
  sql("delete from rate_limits where true");
  sql(`insert into website_settings (key, value, is_public) values ('identity_verification', '{"enabled": true}', false) on conflict (key) do update set value = excluded.value`);
  const email = `identity-${RUN}@example.com`;
  const uid = await ensureCustomer(email, "IdentityE2E2026x");
  sql(`update customer_accounts set identity_due_at = now() - interval '1 day' where id = '${uid}'`);
  const mid = sql(`select member_id from customer_accounts where id = '${uid}'`);

  let shopId = null;
  const b = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  try {
    const cctx = await b.newContext({ permissions: ["camera"] });
    const c = await cctx.newPage();
    await loginCustomer(c, B, email, "IdentityE2E2026x", "/");
    await c.goto(`${B}/`);
    check(await c.locator("[data-testid=identity-banner]").count() === 1, "overdue customer sees the verify banner");
    await c.click("header button[aria-controls=account-menu]");
    check((await c.locator("[data-testid=drawer-verify]").innerText()).includes("Verify"), "side menu: the profile circle says Verify");
    await c.click("[data-testid=drawer-verify]");
    await c.waitForURL(/\/account\/verification/);
    await c.goto(`${B}/`);
    await c.click("[data-testid=identity-banner-link]");
    await c.waitForURL(/\/account\/verification/);
    check(await c.locator("[data-testid=identity-blocked]").count() === 1, "verification page says ordering is blocked");
    check(await c.locator("[data-testid=identity-doc-type] option").count() === 2, "documents: Fayda and passport only");
    check(await c.locator("input[type=file][data-testid=identity-front]").count() === 1 && await c.locator("input[type=file][data-testid=identity-selfie]").count() === 0,
      "selfie has no file picker (live camera only)");

    // A dark camera (lens covered): the green circle shows, and the photo is refused with a hint.
    const dark = await (await b.newContext({ permissions: ["camera"], storageState: await cctx.storageState() })).newPage();
    await dark.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const cv = document.createElement("canvas");
        cv.width = 640; cv.height = 480;
        const g = cv.getContext("2d");
        const paint = () => { g.fillStyle = "#050505"; g.fillRect(0, 0, 640, 480); };
        paint(); setInterval(paint, 100);
        return cv.captureStream(10);
      };
    });
    await dark.goto(`${B}/account/verification`);
    await dark.click("[data-testid=identity-camera]");
    await dark.waitForFunction(() => { const v = document.querySelector("[data-testid=identity-video]"); return v && v.videoWidth > 0; }, null, { timeout: 15000 });
    check(await dark.locator("[data-testid=identity-face-guide]").isVisible() && (await dark.locator("[data-testid=identity-face-hint]").innerText()).includes("green circle"),
      "camera shows the green face circle and the hint");
    await dark.click("[data-testid=identity-take]");
    await dark.waitForSelector("[data-testid=identity-error]");
    check((await dark.locator("[data-testid=identity-error]").innerText()).includes("too dark") && await dark.locator("[data-testid=identity-selfie-preview]").count() === 0,
      "a dark selfie is refused (try again in better light)");
    await dark.context().close();

    await sendCheck(c, "1234 5678 9012");
    check(await c.locator("[data-testid=identity-pending]").count() === 1, "sent → waiting for review");
    const first = sql(`select id from identity_checks where user_id = '${uid}' and status = 'pending'`);
    check(!!first && sql(`select doc_number from identity_checks where id = '${first}'`) === "1234 5678 9012", "check stored with the ID number");
    check(sql(`select count(*) from storage.objects where bucket_id = 'identity-checks' and name like '${uid}/%'`) === "3", "selfie, front and back stored privately");
    check(sql(`select count(*) from upload_scans where source = 'identity_check' and user_id = '${uid}'`) === "3", "all three files were virus-scanned");

    // The person cannot read their own files back.
    const path = sql(`select selfie_path from identity_checks where id = '${first}'`);
    const blocked = await c.evaluate(async ([url, key, p]) => {
      const r = await fetch(`${url}/storage/v1/object/identity-checks/${p}`, { headers: { apikey: key } });
      return r.status;
    }, [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, path]);
    check(blocked >= 400, `user cannot download the sent selfie (HTTP ${blocked})`);

    // ---- admin: review
    const actx = await b.newContext();
    const a = await actx.newPage();
    await adminLogin(a, B, OWNER.email, OWNER.password);
    await a.goto(`${B}/admin/identity`);
    check(await a.locator("aside a[href='/admin/identity']").count() === 1, "Users → Identity checks in the admin menu");
    const row = a.locator("[data-testid=identity-row]", { hasText: mid });
    check(await row.count() === 1, "waiting list shows the person by User ID");
    await row.locator("[data-testid=identity-open]").click();
    await a.waitForURL(/\/admin\/identity\/[0-9a-f-]{36}$/);
    await a.waitForSelector("[data-testid=identity-selfie]");
    const loaded = await a.evaluate(() => [...document.querySelectorAll("img[data-testid^=identity-]")].every((i) => i.complete && i.naturalWidth > 0));
    check(loaded && await a.locator("[data-testid=identity-front-file]").count() === 1 && await a.locator("[data-testid=identity-back-file]").count() === 1,
      "reviewer sees selfie, front and back");
    check((await a.locator("[data-testid=identity-doc-number-shown]").innerText()).includes("1234 5678 9012"), "reviewer sees the ID number");
    await a.fill("[data-testid=identity-reject-reason]", "The ID photo is blurred");
    await a.click("button:has-text('Reject')");
    await a.waitForSelector("[data-testid=identity-done]", { timeout: 15000 });
    check(sql(`select status from identity_checks where id = '${first}'`) === "rejected", "rejected");

    await c.goto(`${B}/account/verification`);
    check((await c.locator("[data-testid=identity-rejected]").innerText()).includes("blurred"), "customer sees the reason");
    await sendCheck(c, "1234 5678 9012");
    check(await c.locator("[data-testid=identity-pending]").count() === 1, "sent again");
    const second = sql(`select id from identity_checks where user_id = '${uid}' and status = 'pending'`);

    await a.goto(`${B}/admin/identity/${second}`);
    await a.click("button:has-text('Approve')");
    await a.waitForSelector("[data-testid=identity-done]", { timeout: 15000 });
    check(sql(`select status from identity_checks where id = '${second}'`) === "approved", "approved");
    check(sql(`select identity_verified_at is not null and photo_path like '${uid}/%' from customer_accounts where id = '${uid}'`) === "t", "account marked verified with a profile photo");
    check(sql(`select count(*) from storage.objects where bucket_id = 'profile-photos' and name like '${uid}/%'`) === "1", "selfie copied to profile photos");
    check(Number(sql(`select count(*) from audit_logs where action in ('identity_submitted', 'identity_rejected', 'identity_approved') and entity_id = '${second}' or (action = 'identity_rejected' and entity_id = '${first}')`)) >= 2,
      "reviews in the activity log");

    await c.goto(`${B}/account/verification`);
    check(await c.locator("[data-testid=identity-verified]").count() === 1, "customer sees Verified");
    check(await c.locator("[data-testid=identity-photo]").count() === 1, "verified page shows the photo");
    await c.goto(`${B}/`);
    check(await c.locator("[data-testid=identity-banner]").count() === 0, "banner gone once verified");
    await c.click("header button[aria-controls=account-menu]");
    check(await c.locator("[data-testid=drawer-photo]").count() === 1, "side menu shows the profile photo");
    check(await c.locator("[data-testid=drawer-verify]").count() === 0 && await c.locator("#account-menu a[href='/account/verification']").count() === 0,
      "verified: no Verify in the side menu");
    await c.goto(`${B}/account/details`);
    check(await c.locator("[data-testid=details-identity]").count() === 0, "verified: no identity row on Personal details");

    await a.goto(`${B}/admin/app-users/${uid}`);
    check(await a.locator("[data-testid=app-user-identity]").count() === 1 && await a.locator("[data-testid=app-user-photo]").count() === 1,
      "account page shows the identity card with the photo");

    // ---- courier app and Business app: the header circle says Verify until verified, then nothing about it
    const appUser = async (role, name) => {
      const em = `${role}-id-${RUN}@example.com`;
      const id = await ensureCustomer(em, "IdentityE2E2026x");
      sql(`insert into profiles (id, full_name, role_id) select '${id}', '${name}', id from admin_roles where key = '${role}' on conflict (id) do nothing`);
      sql(`update customer_accounts set identity_due_at = now() + interval '5 days' where id = '${id}'`);
      return { em, id };
    };
    sql(`update website_settings set value = '{"enabled": true}' where key = 'identity_verification'`);
    const kr = await appUser("courier", "Identity Courier");
    const k = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await adminLogin(k, B, kr.em, "IdentityE2E2026x", "/courier");
    await k.goto(`${B}/courier`);
    check((await k.locator("header [data-testid=app-verify]").innerText()).includes("Verify"), "courier app: header circle says Verify");
    await k.click("header [data-testid=app-verify]");
    await k.waitForURL(/\/courier\/verification/);
    sql(`update customer_accounts set identity_verified_at = now() where id = '${kr.id}'`);
    await k.goto(`${B}/courier`);
    check(await k.locator("[data-testid=app-verify]").count() === 0 && await k.locator("[data-testid=identity-banner]").count() === 0, "courier app: nothing about verifying once verified");

    // Its own shop (linking a user to an existing shop, e.g. the in-house one, would change other tests' orders); removed at the end.
    shopId = sql(`insert into partner_shops (name, slug, address_line, phone, zone_id) select 'Identity Test Shop ${RUN}', 'identity-test-${RUN}', 'Bole', '+251911000000', id from delivery_zones order by created_at limit 1 returning id`);
    const pr = await appUser("partner", "Identity Shop User");
    sql(`insert into partner_staff (profile_id, shop_id) values ('${pr.id}', '${shopId}')`);
    const z = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await adminLogin(z, B, pr.em, "IdentityE2E2026x", "/business");
    await z.goto(`${B}/business`);
    check((await z.locator("header [data-testid=app-verify]").innerText()).includes("Verify"), "Business app: header circle says Verify");
    sql(`update customer_accounts set identity_verified_at = now() where id = '${pr.id}'`);
    await z.goto(`${B}/business`);
    check(await z.locator("[data-testid=app-verify]").count() === 0, "Business app: no Verify once verified");

    // Switch off → nobody is blocked.
    sql(`update customer_accounts set identity_verified_at = null where id = '${uid}'`);
    sql(`update website_settings set value = '{"enabled": false}' where key = 'identity_verification'`);
    await a.goto(`${B}/admin/identity`);
    check(await a.locator("[data-testid=identity-off]").count() === 1, "admin page says checks are switched off");
    await c.goto(`${B}/`);
    check(await c.locator("[data-testid=identity-banner]").count() === 0, "no banner while switched off");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    sql(`update website_settings set value = '{"enabled": false}' where key = 'identity_verification'`);
    if (shopId) sql(`delete from partner_staff where shop_id = '${shopId}'; delete from partner_shops where id = '${shopId}'`);
    await b.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((x) => x.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
