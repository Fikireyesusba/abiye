/** Shared helpers for browser tests: confirmed customer accounts on LOCAL Supabase only. */
const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SECRET = process.env.SUPABASE_SECRET_KEY;
if (!/127\.0\.0\.1|localhost/.test(SUPA ?? "")) throw new Error("Local Supabase only");

/** Create (or reuse) an email-confirmed, APPROVED customer via the Auth admin API. Returns the user id. */
async function ensureCustomer(email, password, { approved = true, emailVerified = true } = {}) {
  // Remembered for hrLogin / serviceLogin (0190: every portal signs in with the account password).
  (globalThis.__e2ePasswords ??= new Map()).set(email.toLowerCase(), password);
  const headers = { apikey: SECRET, authorization: `Bearer ${SECRET}`, "content-type": "application/json" };
  const res = await fetch(`${SUPA}/auth/v1/admin/users`, {
    method: "POST", headers, body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { full_name: "E2E Customer", accepted_terms: "true" } }),
  });
  let id = res.ok ? (await res.json()).id : null;
  if (!id) {
    const list = await (await fetch(`${SUPA}/auth/v1/admin/users?per_page=1000`, { headers })).json();
    const user = list.users.find((u) => u.email === email);
    if (!user) throw new Error(`could not create customer ${email}: ${res.status}`);
    id = user.id;
  }
  // New accounts start "Under verification"; test customers are approved unless a test asks otherwise.
  if (approved) await fetch(`${SUPA}/rest/v1/rpc/approve_invited_customer`, { method: "POST", headers, body: JSON.stringify({ p_user_id: id }) });
  // 0192: every account verifies its email once; test accounts are verified unless a test asks otherwise.
  if (emailVerified) await fetch(`${SUPA}/rest/v1/rpc/email_mark_verified`, { method: "POST", headers, body: JSON.stringify({ p_user_id: id, p_email: email }) });
  return id;
}

async function loginCustomer(page, base, email, password, next = "/account/settings") {
  await page.goto(`${base}/account/login?next=${encodeURIComponent(next)}`);
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.click("form button[type=submit]");
  await page.waitForURL((u) => !u.pathname.startsWith("/account/login"), { timeout: 15000 });
  // Signing in always lands on the main page; tests then open the page they need.
  if (next && next !== "/" && new URL(page.url()).pathname === "/") await page.goto(`${base}${next}`);
}

/** Help & support: the ticket form sits under "Fill in the ticket yourself" while Fikir is on. */
/**
 * Help & support: the plain ticket form. While Fikir is on it appears only once Fikir could not help,
 * so ask something it has no article for first.
 */
async function openSupportForm(page) {
  if (await page.locator("[data-testid=support-chat-closed], [data-testid=support-chat]").count()) {
    if (await page.locator("[data-testid=support-form-toggle]").count() === 0) {
      const open = page.locator("[data-testid=support-chat-open]");
      if (await open.count()) await open.click();
      await page.fill("[data-testid=support-chat-input]", "how do I fix the carburettor of a tractor");
      await page.click("[data-testid=support-chat-send]");
      await page.waitForSelector("[data-testid=support-form-toggle]", { timeout: 20000 });
    }
    const toggle = page.locator("[data-testid=support-form-toggle]");
    if (!(await toggle.evaluate((d) => d.open))) await toggle.locator("summary").click();
  }
}

/**
 * A phone number no other account uses (one account per phone since migration 0087): "09XXXXXXXX".
 * Random, so repeated test runs never collide with numbers saved by earlier runs.
 */
function uniquePhone() {
  return `09${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
}

/** Checkout contact fields come from the account (read-only once set): fill only when editable.
 *  Phone fields get a fresh unique number (the value given is only an example). */
async function fillIfEditable(page, selector, value) {
  const el = page.locator(selector);
  if ((await el.getAttribute("readonly")) === null) await el.fill(/phone/i.test(selector) ? uniquePhone() : value);
}

module.exports = { openSupportForm, ensureCustomer, loginCustomer, fillIfEditable, uniquePhone };
