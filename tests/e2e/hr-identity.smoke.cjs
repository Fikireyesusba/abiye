/**
 * HR + Finance queues and identity (0121): the Super Admin saves a person's HR details (Fayda with expiry), a partner
 * shop's business licence and owner; expiring items open automatic HR tickets that show who / what; a ticket moves
 * from L1 to Finance; the customer ID switch is off (no ID page) and on (customer saves an ID, staff see it).
 *   NODE_PATH=$(npm root -g):$(pwd)/node_modules node --env-file=.env.local tests/e2e/hr-identity.smoke.cjs
 */
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { adminLogin, hrLogin, serviceLogin } = require("./_admin.cjs");
const { ensureCustomer, loginCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const toast = (page, text) => page.waitForSelector(`[data-sonner-toast]:has-text("${text}")`, { timeout: 20000 });
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

(async () => {
  sql("delete from rate_limits; update website_settings set value = value || '{\"customer_id\": false}' where key = 'services'");
  const pid = await ensureCustomer(`hrperson-${RUN}@example.com`, "HrPerson2026x");
  sql(`insert into profiles (id, full_name, role_id) values ('${pid}', 'Hr Person ${RUN}', (select id from admin_roles where key = 'staff'))`);
  const shop = sql(`insert into partner_shops (name, zone_id, address_line, phone) values ('HR Shop ${RUN}', (select id from delivery_zones order by sort_order limit 1), 'Bole 1', '+251911000777') returning id`);
  const buyerMail = `hrbuyer-${RUN}@example.com`;
  const buyer = await ensureCustomer(buyerMail, "HrBuyer2026xx");
  const b = await chromium.launch();
  try {
    const o = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    o.on("dialog", (d) => d.accept());
    await adminLogin(o, B, "owner@abiye.local", process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026");
    // The service portal signs in with its own password (0180): its own browser, as on service.abiye.site.
    const os = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    os.on("dialog", (d) => d.accept());
    await serviceLogin(os, B, "owner@abiye.local");
    // HR details and documents are on the HR portal employee page (0184), with its own sign-in.
    const oh = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    oh.on("dialog", (d) => d.accept());
    await hrLogin(oh, B, "owner@abiye.local");
    const emp = sql(`select id from employees where profile_id = '${pid}'`);
    check(emp.length === 36, "the new staff account got an HR record");

    // ---- HR details: an ID number is required; Fayda with an expiry date
    await oh.goto(`${B}/hr/employees/${emp}`);
    await oh.click("[data-testid=hr-form] [data-testid=edit-unlock]");
    await oh.click("[data-testid=hr-form] button:has-text('Save HR details')");
    await toast(oh, "Enter the Fayda number or the passport number");
    check(true, "HR details: an ID number is required");
    await oh.fill("[data-testid=hr-fayda]", "123456789012");
    await oh.fill("[data-testid=hr-fayda-expiry]", day(12));
    await oh.click("[data-testid=hr-form] button:has-text('Save HR details')");
    await toast(oh, "HR details saved");
    check(sql(`select fayda_expiry from staff_hr where profile_id = '${pid}'`) === day(12), "Fayda number and expiry saved");

    // ---- documents uploaded on the same page (HR details & documents)
    const pdf = require("path").join(require("os").tmpdir(), `hr-${RUN}.pdf`);
    require("fs").writeFileSync(pdf, "%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
    const up = oh.locator("[data-testid=person-hr] form").filter({ has: oh.locator("input[name=file]") });
    await up.locator("select[name=kind]").selectOption("fayda");
    await up.locator("input[name=title]").fill("Fayda card");
    await up.locator("input[name=expires_on]").fill(day(400));
    await up.locator("input[name=file]").setInputFiles(pdf);
    await up.locator("button:has-text('Upload document')").click();
    await toast(oh, "Document saved");
    check(sql(`select count(*) from documents where profile_id = '${pid}' and kind = 'fayda'`) === "1", "document uploaded on the person's HR page");
    await oh.reload();
    check(await oh.locator("[data-testid=document-list] a:has-text('Fayda card')").count() === 1, "the document is listed with a private link");
    await o.goto(`${B}/admin/hr?q=${encodeURIComponent(`hr person ${RUN}`)}`);
    check((await o.locator("[data-testid=hr-person]").first().innerText()).includes("Fayda"), "HR list: the person with their ID and documents");

    // ---- shop: business licence + owner
    await o.goto(`${B}/admin/partners/${shop}`);
    const f = o.locator("[data-testid=shop-legal-form]");
    await f.locator("[data-testid=edit-unlock]").click();
    await f.locator("[data-testid=licence-number]").fill("AA/14/999");
    await f.locator("[data-testid=licence-expiry]").fill(day(-2));
    await f.locator("input[name=owner_full_name]").fill("Almaz Owner");
    await f.locator("select[name=owner_id_type]").selectOption("passport");
    await f.locator("input[name=owner_id_number]").fill("ep7654321");
    await f.locator("button:has-text('Save licence')").click();
    await toast(o, "Business licence and owner details saved");
    check(sql(`select business_licence_number || ' ' || owner_id_number from shop_legal where shop_id = '${shop}'`) === "AA/14/999 EP7654321", "shop licence and owner saved");
    await o.click("[data-testid=shop-documents-link]");
    await o.waitForSelector("[data-testid=shop-legal-summary]");
    check((await o.locator("[data-testid=shop-legal-summary]").innerText()).includes("AA/14/999"), "shop documents page shows the licence");
    check(new URL(o.url()).searchParams.get("tab") === "documents" && await o.locator("[data-testid=shop-documents]").count() === 1, "the shop's documents are a tab on its own page");

    // ---- automatic HR tickets
    sql("select private.expiry_ticket_scan()");
    const tf = sql(`select id from support_tickets where source = 'system' and about_profile = '${pid}'`);
    const ts = sql(`select id from support_tickets where source = 'system' and about_shop = '${shop}' and subject like 'Expired: Business licence%'`);
    check(tf.length === 36 && ts.length === 36, "HR tickets opened: the person's Fayda and the shop's expired licence");
    await os.goto(`${B}/service/queues/hr`);
    check((await os.locator("[data-testid=queue-about]").innerText()).includes("automatically"), "HR queue tab with its explanation");
    check(await os.locator(`[data-testid=queue-ticket][data-source=system]:has-text("Hr Person ${RUN}")`).count() === 1, "HR queue lists the automatic ticket");
    await os.goto(`${B}/service/customer/${tf}`);
    check((await os.locator("[data-testid=template-description]").innerText()).includes("Fayda (national ID) of Hr Person"), "ticket says which document of whom");
    check((await os.locator("[data-testid=ticket-about]").first().innerText()).includes(`Hr Person ${RUN}`), "ticket shows who it is about");
    sql(`update staff_hr set fayda_expiry = '${day(900)}' where profile_id = '${pid}'; select private.expiry_ticket_scan();`);
    check(sql(`select status from support_tickets where id = '${tf}'`) === "resolved", "renewed: the HR ticket resolves itself");

    // ---- end date (left)
    await oh.goto(`${B}/hr/employees/${emp}`);
    await oh.click("[data-testid=hr-form] [data-testid=edit-unlock]");
    await oh.fill("[data-testid=hr-form] [data-testid=hr-start]", day(-300));
    await oh.fill("[data-testid=hr-form] [data-testid=hr-end]", day(0));
    await oh.fill("[data-testid=hr-form] input[name=end_reason]", "Resigned");
    await oh.click("[data-testid=hr-form] button:has-text('Save HR details')");
    await toast(oh, "HR details saved");
    await oh.reload();
    check((await oh.locator("[data-testid=hr-left]").innerText()).includes("Resigned"), "end date: shown as left, with the reason");
    await o.goto(`${B}/admin/hr?tab=left`);
    check(await o.locator(`[data-testid=hr-person]:has-text("Hr Person ${RUN}")`).count() === 1, "HR → Left lists them");

    // ---- move a customer ticket from L1 to Finance
    const t = sql(`insert into support_tickets (user_id, category, subject, details) values ('${buyer}', 'payment', 'Refund ${RUN}', 'Where is my refund for last week?') returning id`);
    await os.goto(`${B}/service/customer/${t}`);
    await os.selectOption("[data-testid=move-level]", "5");
    check(await os.locator("[data-testid=escalation-template]").count() === 0, "to Finance: a transfer note, not the escalation template");
    await os.fill("[data-testid=move-note]", "Refund question for Finance");
    await os.click("button:has-text('Move ticket')");
    await toast(os, "Moved to Finance");
    check(sql(`select level from support_tickets where id = '${t}'`) === "5", "ticket in the Finance queue");
    // 0124: HR / Finance tickets are never given out automatically, even with a member available — someone takes them
    const me = "(select id from auth.users where email = 'owner@abiye.local')";
    sql(`insert into private.ticket_queue_members (profile_id, level) select ${me}, 5 on conflict do nothing;
         insert into private.ticket_agents (profile_id, available, available_since) select ${me}, true, now() on conflict (profile_id) do update set available = true, available_since = now();
         update profiles set on_duty = true, on_duty_since = now(), last_active_at = now() where id = ${me}; select private.assign_waiting_tickets();`);
    check(sql(`select coalesce(assigned_to::text, 'none') from support_tickets where id = '${t}'`) === "none", "Finance: waits in the queue although a member is available");
    await os.goto(`${B}/service/customer/${t}`);
    await os.click("[data-testid=take-ticket] button:has-text('Take this ticket')");
    await toast(os, "Ticket updated");
    check(sql(`select assigned_to = ${me} from support_tickets where id = '${t}'`) === "t", "Finance: a member takes the ticket");
    sql(`update private.ticket_agents set available = false where profile_id = ${me}; delete from private.ticket_queue_members where profile_id = ${me} and level = 5;`);

    // ---- customer ID: off → no page; on → saved and shown to staff
    const c = await (await b.newContext({ viewport: { width: 420, height: 900 } })).newPage();
    await loginCustomer(c, B, buyerMail, "HrBuyer2026xx");
    await c.goto(`${B}/account/details`);
    check(await c.locator("a[href='/account/identity']").count() === 0, "switch off: no ID section on Personal details");
    await o.goto(`${B}/admin/services`);
    await o.click("[data-testid=edit-unlock]");
    await o.check("#svc-customer_id");
    await o.click("button:has-text('Save')");
    await o.waitForTimeout(1500);
    check(sql("select value ->> 'customer_id' from website_settings where key = 'services'") === "true", "Manage services: Customer ID switched on");
    await c.goto(`${B}/account/details`);
    await c.click("a[href='/account/identity']");
    await c.waitForSelector("[data-testid=identity-form]");
    await c.selectOption("select[name=id_type]", "passport");
    await c.fill("input[name=id_number]", "ep1122334");
    await c.click("[data-testid=identity-form] button[type=submit]");
    await c.waitForSelector("[data-testid=identity-form] [role=status]");
    await o.goto(`${B}/admin/customers/${buyer}`);
    check((await o.locator("[data-testid=customer-id]").innerText()).includes("EP1122334"), "staff see the customer's ID");
  } catch (err) {
    check(false, `crashed: ${err.message.split("\n")[0]}`);
  } finally {
    await b.close();
    sql(`update website_settings set value = value || '{"customer_id": false}' where key = 'services';
         update profiles set is_active = false where id = '${pid}'; update partner_shops set is_active = false where id = '${shop}'`);
  }
  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
