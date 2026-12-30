/**
 * Monitoring (0143 New Relic, 0145 Grafana): the Super Admin starts it; Supabase's every-minute call (heartbeat) needs the
 * database's token; each call sends the numbers to New Relic (a local mock here) and queues no Telegram alert (Grafana
 * sends them). Grafana reads the same numbers from /api/metrics with a Super Admin token. Both dashboard files have the
 * same panels; the alert rules file has one rule per alert.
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
    check((await o.locator("[data-testid=grafana-status]").innerText()).includes("no token yet"), "Grafana: no token yet");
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
    check(queued === "0" && j.queued === 0, `no monitoring alert queued by the website (Grafana sends them; ${j.alerts} active)`);

    // Grafana: token (shown once) → /api/metrics
    const M = `${B}/api/metrics`;
    check((await fetch(M)).status === 401, "metrics link without a token: 401");
    await o.click("[data-testid=grafana-token] button:has-text('Create Grafana token')");
    const t = await o.waitForSelector('[data-sonner-toast]:has-text("Your Grafana token")', { timeout: 20000 });
    const gtok = ((await t.innerText()).match(/\b[0-9a-f]{64}\b/) ?? [""])[0];
    check(gtok.length === 64 && sql("select metrics_token_hash is not null from private.monitoring") === "t", "Grafana token shown once, fingerprint stored");
    const basic = `Basic ${Buffer.from(`grafana:${gtok}`).toString("base64")}`;
    const mr = await fetch(M, { headers: { authorization: basic } });
    const text = await mr.text();
    check(["abiye_identity_checks_pending ", "abiye_email_unverified ", "abiye_activations_pending ", "abiye_accounts_deleted_month ", "abiye_service_sla_breached ", "abiye_leave_pending_hr "].every((m) => text.includes(m))
      && text.includes('abiye_alert{alert="service_sla_breached"') && text.includes('abiye_alert{alert="identity_waiting_1d"'),
      "0194: ID checks, email, activation, deletion, ticket targets and HR leave are in the numbers");
    check(mr.status === 200 && text.includes("abiye_up 1") && text.includes("abiye_payments_pending ") && text.includes('abiye_alert{alert="payments_waiting_1h"')
      && !text.includes("@"), "Grafana reads the same numbers with Basic auth (user grafana, token as password)");
    {
      // Stuck notifications: the details list their kind (never "[no value]")
      sql(`insert into notifications_outbox (channel, event_type, dedupe_key, payload, created_at) values ('telegram', 'admin_action', 'e2e-stuck-' || gen_random_uuid(), '{"action":"app_sound_set"}', now() - interval '20 minutes')`);
      const busy = (await (await fetch(M, { headers: { authorization: basic } })).text()).split("\n").find((l) => l.startsWith('abiye_alert{alert="notifications_backlog"')) ?? "";
      check(/details="[^"]*Telegram: admin action ×\d+/.test(busy) && !/ 0$/.test(busy), "Notifications stuck: details list the kind and channel of what is waiting");
      sql("delete from notifications_outbox where dedupe_key like 'e2e-stuck-%'");
    }
    check((await fetch(M, { headers: { authorization: `Basic ${Buffer.from(`grafana:${"0".repeat(64)}`).toString("base64")}` } })).status === 401, "a wrong Grafana token: 401");

    await o.reload();
    const panel = await o.locator("[data-testid=monitoring-status]").innerText();
    check(panel.includes("numbers sent") && (await o.locator("[data-testid=monitoring-running]").innerText()) === "on", "panel: running, numbers sent");
    check((await o.locator("[data-testid=grafana-status]").innerText()).includes("last read"), "panel: Grafana last read");

    const d = await o.request.get(`${B}/admin/notifications/newrelic-dashboard?account=1234567`);
    const dash = await d.json();
    check(d.status() === 200 && dash.pages.length === 5 && JSON.stringify(dash).includes('"accountIds":[1234567]'), "dashboard file with the account ID");
    check(!((await fetch(`${B}/admin/notifications/newrelic-dashboard?account=1234567`, { redirect: "manual" })).headers.get("content-type") ?? "").includes("json"), "dashboard file: not for visitors");
    const g = await (await o.request.get(`${B}/admin/notifications/grafana-dashboard`)).json();
    const gTitles = g.panels.filter((p) => p.type !== "row").map((p) => p.title);
    const nTitles = dash.pages.flatMap((p) => p.widgets.map((w) => w.title));
    check(JSON.stringify(gTitles) === JSON.stringify(nTitles), `Grafana dashboard file: the same ${gTitles.length} panels as New Relic`);
    const rules = await (await o.request.get(`${B}/admin/notifications/grafana-alerts`)).text();
    check((rules.match(/^ {6}- alert:/gm) ?? []).length >= 19 && rules.includes("Website or database down"), "Grafana alert rules file");
    check(!((await fetch(`${B}/admin/notifications/grafana-dashboard`, { redirect: "manual" })).headers.get("content-type") ?? "").includes("json"), "Grafana files: not for visitors");
    o.once("dialog", (dlg) => dlg.accept());
    await o.click("[data-testid=grafana-token] button:has-text('Remove Grafana token')");
    await toast(o, "Grafana token removed");
    check((await fetch(M, { headers: { authorization: basic } })).status === 401, "removed token: 401");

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
