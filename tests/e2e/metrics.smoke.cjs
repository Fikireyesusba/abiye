/**
 * Grafana metrics link /api/metrics: only with the token the Super Admin creates in the admin (no Vercel variable);
 * Bearer or Basic auth; Prometheus text; numbers plus, per alert, IDs (User IDs, order numbers, SKUs) and an admin link —
 * never names or emails.
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/metrics.smoke.cjs
 */
const { execSync } = require("child_process");
const { chromium } = require("playwright");
const { adminLogin } = require("./_admin.cjs");
const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const U = `${B}/api/metrics`;

(async () => {
  sql("delete from rate_limits where key like 'metrics%'");
  const b = await chromium.launch();
  try {
    sql("update website_settings set value = value - 'metrics_token_hash' where key = 'monitoring'");
    check((await fetch(U)).status === 401, "no token created yet: the link refuses everyone (401)");
    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    await adminLogin(o, B, "owner@abiye.local", process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026");
    await o.goto(`${B}/admin/notifications?tab=telegram`);
    check(await o.locator("[data-testid=grafana-alerts-toggle]").count() === 0 && !(await o.locator("main").innerText()).includes("Stock group"),
      "cleanup: no Grafana switch and no Stock group any more");
    await o.click("[data-testid=grafana-token] button:has-text('Create Grafana token')");
    await o.waitForSelector("[data-testid=grafana-token] [role=status]");
    const shown = (await o.locator("[data-testid=grafana-token] [role=status]").innerText()).match(/\n([A-Za-z0-9_-]{40})\n/)?.[1];
    check(!!shown && sql("select length(value->>'metrics_token_hash') from website_settings where key = 'monitoring'") === "64"
      && sql("select count(*) from website_settings where value::text like '%" + shown + "%'") === "0", "Super Admin creates a token: shown once, only its fingerprint stored");
    check((await fetch(U, { headers: { authorization: "Bearer wrong-token-wrong-token-wrong-token-xx" } })).status === 401, "a wrong token is refused");
    const r = await fetch(U, { headers: { authorization: `Basic ${Buffer.from(`grafana:${shown}`).toString("base64")}` } });
    const text = await r.text();
    check(r.status === 200 && /text\/plain/.test(r.headers.get("content-type") ?? "") && r.headers.get("cache-control") === "no-store" && text.includes("abiye_up 1"),
      "Basic auth (Grafana Cloud): 200, Prometheus text, not cached");
    check((await fetch(U, { headers: { authorization: `Bearer ${shown}` } })).status === 200, "Bearer token works too");
    const pending = sql("select count(*) from payment_submissions where status = 'pending'");
    check(text.includes(`abiye_payments_pending ${pending}`) && /abiye_deliveries\{stage="waiting_courier"\} \d+/.test(text), "metrics match the database");
    const lines = text.split("\n").filter((l) => l && !l.startsWith("#"));
    check(lines.filter((l) => !l.startsWith("abiye_alert{")).every((l) => /^abiye_[a-z0-9_]+(\{[a-z_]+="[A-Za-z0-9_-]+"\})? -?\d+(\.\d+)?$/.test(l)), "totals: numbers only");
    const alerts = lines.filter((l) => l.startsWith("abiye_alert{"));
    const soldOut = sql("select coalesce(string_agg(sku, ', ' order by sku), '') from (select sku from products where status = 'active' and track_inventory and stock_quantity <= 0 order by sku limit 10) x");
    check(alerts.length >= 15 && alerts.every((l) => /ids="[A-Za-z0-9 ,_.+-]*",details="[^"<>&]*",link="http[^"]+\/admin\/[^"]*"/.test(l)) && !text.includes("@"),
      "each alert carries IDs, details and an Open-in-admin link; no email anywhere");
    const soldOutLine = alerts.find((l) => l.includes('alert="sold_out"')) ?? "";
    check(!soldOut || /details="\d{2} [A-Z][a-z]{2} \d{2}:\d{2} · [^"]*sold out · [^"]*stock 0/.test(soldOutLine),
      `details: Warsaw time, SKU, what and reason (${soldOutLine.slice(0, 160)})`);
    check(!soldOut || alerts.some((l) => l.includes('alert="sold_out"') && l.includes(soldOut.split(", ")[0])), "sold-out alert names the SKU");
    o.on("dialog", (d) => d.accept());
    await o.reload();
    await o.click("[data-testid=grafana-token] button:has-text('Remove token')");
    await o.waitForSelector('[data-sonner-toast]:has-text("Grafana token removed")');
    check((await fetch(U, { headers: { authorization: `Bearer ${shown}` } })).status === 401, "removed: the old token no longer works");
    const anon = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/metrics_snapshot`, {
      method: "POST", headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "content-type": "application/json" }, body: "{}" });
    check(anon.status >= 400, `the database function cannot be called from the browser (${anon.status})`);
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    await b.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
