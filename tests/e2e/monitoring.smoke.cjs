/**
 * Monitoring (0143, New Relic): the Super Admin starts it; Supabase's every-minute call (heartbeat) needs the database's
 * token; each call sends the numbers to New Relic (a local mock here) and queues new alerts for the Monitoring group;
 * the panel shows the last check / New Relic result; the dashboard file carries the account ID.
 * The test server needs NEW_RELIC_LICENSE_KEY and NEW_RELIC_METRIC_API_URL=http://127.0.0.1:4611/metric/v1 (.env.local).
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/monitoring.smoke.cjs
 */
const http = require("http");
const { execSync } = require("child_process");
const { chromium } = require("playwright");
const { adminLogin } = require("./_admin.cjs");
const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });
const U = `${B}/api/monitoring/heartbeat`;

// New Relic Metric API mock
const received = [];
const nr = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => { received.push({ key: req.headers["api-key"], url: req.url, body }); res.writeHead(202); res.end('{"requestId":"x"}'); });
}).listen(4611, "127.0.0.1");

(async () => {
  sql("delete from rate_limits where key like 'monitoring%'");
  const b = await chromium.launch();
  try {
    check((await fetch(U, { method: "POST" })).status === 401, "heartbeat without a token: 401");
    check((await fetch(U, { method: "POST", headers: { authorization: `Bearer ${"x".repeat(64)}` } })).status === 401, "a wrong token: 401");

    const o = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    await adminLogin(o, B, "owner@abiye.local", process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026");
    await o.goto(`${B}/admin/notifications?tab=telegram`);
    check(!(await o.locator("main").innerText()).includes("Grafana"), "no Grafana in the admin any more");
    const stop = o.locator("[data-testid=monitoring-status] button:has-text('Stop monitoring')");
    if (await stop.count()) { o.once("dialog", (d) => d.accept()); await stop.click(); await toast(o, "Monitoring stopped"); }
    await o.click("[data-testid=monitoring-status] button:has-text('Start monitoring')");
    await toast(o, "Monitoring started");
    check(sql("select count(*) from cron.job where jobname = 'abiye-monitoring'") === "1", "Start monitoring: Supabase calls the site every minute");
    const token = sql("select token from private.monitoring");
    check(/^[0-9a-f]{64}$/.test(token), "the database made its own token");

    const before = sql("select coalesce(max(id), 0) from notifications_outbox");
    const r = await fetch(U, { method: "POST", headers: { authorization: `Bearer ${token}` } });
    const j = await r.json();
    check(r.status === 200 && j.ok && j.new_relic === "sent", `heartbeat with the token: numbers sent (${JSON.stringify(j)})`);
    const got = received.at(-1);
    const batch = got ? JSON.parse(got.body)[0] : null;
    const names = new Set((batch?.metrics ?? []).map((m) => m.name));
    check(!!got && got.key?.length >= 32 && got.url === "/metric/v1" && batch.common.attributes.app === "abiye"
      && names.has("abiye.up") && names.has("abiye.payments_pending") && names.has("abiye.orders") && !got.body.includes("@"),
      "New Relic gets gauges abiye.* with the licence key, no emails");
    const queued = sql(`select count(*) from notifications_outbox where id > ${before} and event_type = 'monitoring_alert'`);
    check(Number(queued) === j.queued && Number(queued) === j.alerts, `each active alert queued once for group E (${queued})`);
    const r2 = await (await fetch(U, { method: "POST", headers: { authorization: `Bearer ${token}` } })).json();
    check(r2.queued === 0, "next minute, nothing new: no message");

    await o.reload();
    const panel = await o.locator("[data-testid=monitoring-status]").innerText();
    check(panel.includes("numbers sent") && (await o.locator("[data-testid=monitoring-running]").innerText()) === "on", "panel: running, numbers sent");

    const d = await o.request.get(`${B}/admin/notifications/newrelic-dashboard?account=1234567`);
    const dash = await d.json();
    check(d.status() === 200 && dash.pages.length === 4 && JSON.stringify(dash).includes('"accountIds":[1234567]'), "dashboard file with the account ID");
    check(!((await fetch(`${B}/admin/notifications/newrelic-dashboard?account=1234567`, { redirect: "manual" })).headers.get("content-type") ?? "").includes("json"), "dashboard file: not for visitors");

    o.once("dialog", (dlg) => dlg.accept());
    await o.click("[data-testid=monitoring-status] button:has-text('Stop monitoring')");
    await toast(o, "Monitoring stopped");
    check(sql("select count(*) from cron.job where jobname = 'abiye-monitoring'") === "0"
      && (await fetch(U, { method: "POST", headers: { authorization: `Bearer ${token}` } })).status === 401, "stop: no more calls, old token refused");
  } catch (e) {
    check(false, `crashed: ${e.message.split("\n")[0]}`);
  } finally {
    await b.close();
    nr.close();
  }
  console.log(results.join("\n"));
  const failed = results.filter((x) => x.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
