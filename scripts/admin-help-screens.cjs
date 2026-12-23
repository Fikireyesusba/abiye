#!/usr/bin/env node
/**
 * Screenshots for the admin help (LOCAL ONLY: the local test server and the local database, never production).
 *   npm run help:screens               every screenshot in src/content/admin-help/manifest.json
 *   npm run help:screens -- couriers   only the screenshots of these articles
 * Needs the local server (http://127.0.0.1:3100 or BASE_URL on localhost) and the local Super Admin (owner@abiye.local).
 */
const path = require("node:path");
const fs = require("node:fs");
const { chromium } = require("playwright");
const { adminLogin, serviceLogin, hrLogin } = require("../tests/e2e/_admin.cjs");

const ROOT = path.join(__dirname, "..");
const B = process.env.BASE_URL ?? "http://127.0.0.1:3100";
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(B)) { console.error("Screenshots are taken on the local server only."); process.exit(1); }
const OWNER = { email: process.env.HELP_ADMIN_EMAIL ?? "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "src/content/admin-help/manifest.json"), "utf8"));
const only = new Set(process.argv.slice(2));

(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })).newPage();
  await adminLogin(page, B, OWNER.email, OWNER.password, "/admin");
  // The service and HR portals have their own sign-ins (0180): one browser each, signed in when first needed.
  const portals = {};
  const pageFor = async (p) => {
    const kind = /^\/service(\/|\?|$)/.test(p) ? "service" : /^\/hr(\/|\?|$)/.test(p) ? "hr" : null;
    if (!kind) return page;
    if (!portals[kind]) {
      portals[kind] = await (await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })).newPage();
      if (kind === "service") await serviceLogin(portals[kind], B, OWNER.email);
      else await hrLogin(portals[kind], B, OWNER.email);
    }
    return portals[kind];
  };
  let n = 0;
  for (const a of manifest) {
    if (only.size && !only.has(a.slug)) continue;
    for (const s of a.shots) {
      const page = await pageFor(s.path);
      await page.goto(B + s.path, { waitUntil: "networkidle" }).catch(() => null);
      if (s.click) {
        // Open the first entry of a list (detail pages have no fixed address).
        const ok = await page.click(s.click, { timeout: 5000 }).then(() => true, () => false);
        if (!ok) console.warn(`  ${s.name}: could not click ${s.click} (no entry in the local data?)`);
        else await page.waitForLoadState("networkidle").catch(() => null);
      }
      if (s.then) {
        // Then a tab on that page (e.g. a shop's Products tab).
        const ok = await page.click(s.then, { timeout: 5000 }).then(() => true, () => false);
        if (!ok) console.warn(`  ${s.name}: could not click ${s.then}`);
        else await page.waitForLoadState("networkidle").catch(() => null);
      }
      await page.waitForTimeout(400);
      // No toasts or the install prompt in the pictures.
      await page.addStyleTag({ content: "[data-sonner-toaster]{display:none!important}" }).catch(() => null);
      await page.screenshot({ path: path.join(ROOT, "src/content/admin-help/screens", `${s.name}.jpg`), type: "jpeg", quality: 70 });
      n++;
      console.log(`✓ ${s.name}  ${s.path}`);
    }
  }
  await b.close();
  console.log(`${n} screenshots saved.`);
})().catch((e) => { console.error(e); process.exit(1); });
