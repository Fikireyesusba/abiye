/**
 * Customer accounts, sign-in-to-order, editable terms, bank & social info.
 * LOCAL Supabase (with the mail catcher on :54324) + app on BASE_URL.
 *   NODE_PATH=$(npm root -g) node --env-file=.env.local tests/e2e/account.smoke.cjs
 */
const { chromium } = require("playwright");
const { adminLogin, lastCode } = require("./_admin.cjs");
const { execSync } = require("child_process");
const { ensureCustomer, loginCustomer } = require("./_customer.cjs");

const B = process.env.BASE_URL ?? "http://localhost:3100";
const MAIL = "http://127.0.0.1:54324";
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const OWNER = { email: "owner@abiye.local", password: process.env.ADMIN_E2E_PASSWORD ?? "LocalDevOwner2026" };
const sql = (q) => execSync(`psql -Atq -v ON_ERROR_STOP=1 "${DB}"`, { input: q }).toString().trim().split("\n").pop() ?? "";
const results = [];
const check = (ok, msg) => results.push(`${ok ? "ok  " : "FAIL"} - ${msg}`);
const RUN = Date.now().toString(36);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Latest email to `to` (Mailpit), returning the /auth/confirm link inside it. */
async function emailLink(to, subjectPart) {
  for (let i = 0; i < 40; i++) {
    const found = await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`)).json();
    const msg = (found.messages ?? []).find((m) => m.Subject.includes(subjectPart));
    if (msg) {
      const full = await (await fetch(`${MAIL}/api/v1/message/${msg.ID}`)).json();
      const href = full.HTML.match(/href="([^"]*\/auth\/confirm[^"]*)"/)?.[1];
      if (href) return href.replace(/&amp;/g, "&");
    }
    await sleep(500);
  }
  throw new Error(`no "${subjectPart}" email for ${to}`);
}

(async () => {
  sql("delete from rate_limits; update products set stock_quantity = 80 where sku = 'SMP-CH-001'");
  const b = await chromium.launch();
  const errors = [];
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));

  // ---- 1. Ordering requires an account
  await p.goto(`${B}/checkout`);
  check(p.url().includes("/account/login?next=%2Fcheckout"), "signed-out visitor sent from /checkout to sign-in");
  check((await p.locator("text=Sign in or create an account to place an order").count()) === 1, "sign-in page explains why");
  check((await p.goto(`${B}/printing`)).status() === 404, "the printing page is gone");

  // ---- 2. Sign up → email confirmation
  const email = `buyer-${RUN}@example.com`;
  // unique +251 9… number for this run
  const phoneLocal = `9${String(parseInt(RUN, 36) % 100000000).padStart(8, "0")}`;
  await p.goto(`${B}/account/signup?next=/checkout`);
  check((await p.locator("[data-slot=phone-input]").innerText()).includes("+251"), "sign-up asks for the phone with a fixed +251");
  await p.fill("#fullName", "Selamawit Tadesse");
  await p.fill("#email", email);
  await p.fill("#phone", phoneLocal);
  await p.fill("#password", "weak");
  await p.fill("#confirm", "weak");
  await p.check("input[name=acceptTerms]"); await p.check("input[name=acceptPrivacy]");
  await p.locator("form button[type=submit]").evaluate((btn) => btn.closest("form").noValidate = true);
  await p.click("form button[type=submit]");
  await p.waitForSelector("[role=alert]:has-text('8 characters')");
  check(true, "weak password rejected by the server");
  await p.fill("#password", "Selam2026pass");
  await p.fill("#confirm", "Selam2026pass");
  await p.uncheck("input[name=acceptTerms]");
  await p.click("form button[type=submit]");
  await p.waitForSelector("[role=alert]:has-text('accept the terms')");
  check(true, "sign-up requires accepting the terms");
  await p.fill("#password", "Selam2026pass");
  await p.fill("#confirm", "Selam2026pass");
  await p.check("input[name=acceptTerms]");
  await p.uncheck("input[name=acceptPrivacy]");
  await p.click("form button[type=submit]");
  await p.waitForSelector("[role=alert]:has-text('privacy policy')");
  check(sql(`select count(*) from auth.users where email = '${email}'`) === "0", "sign-up requires accepting the privacy policy too (separate box)");
  // only Gmail addresses (local tests also allow example / test domains)
  await p.fill("#email", `buyer-${RUN}@outlook.com`);
  await p.fill("#password", "Selam2026pass");
  await p.fill("#confirm", "Selam2026pass");
  await p.check("input[name=acceptTerms]"); await p.check("input[name=acceptPrivacy]");
  await p.click("form button[type=submit]");
  await p.waitForSelector("[role=alert]:has-text('Gmail')");
  check(sql(`select count(*) from auth.users where email = 'buyer-${RUN}@outlook.com'`) === "0", "non-Gmail address refused at sign-up");
  await p.fill("#email", email);
  await p.uncheck("input[name=acceptTerms]");
  await p.fill("#password", "Selam2026pass"); // password fields are cleared after an error (by design)
  await p.fill("#confirm", "Selam2026pass");
  await p.check("input[name=acceptTerms]"); await p.check("input[name=acceptPrivacy]");
  let since = Date.now();
  await p.click("form button[type=submit]");
  await p.waitForURL(/\/account\/verify/);
  check(await p.locator("[data-testid=sms-verify][data-channel=email]").count() === 1
    && sql(`select coalesce(c.phone, 'none') from customer_accounts c join auth.users u on u.id = c.id where u.email = '${email}'`) === "none",
    "sign-up asks for the 6-digit code from the email (0181); the phone is claimed only once the email is confirmed");
  check(sql(`select string_agg(source, ',') from privacy_acceptances a join auth.users u on u.id = a.user_id where u.email = '${email}'`) === "signup",
    "the privacy policy acceptance is recorded at sign-up (with the date and the text accepted)");
  // one account per email and per phone
  const dup = await (await b.newContext()).newPage();
  const signUp = async (mail, ph) => {
    await dup.goto(`${B}/account/signup`);
    await dup.fill("#fullName", "Second Try");
    await dup.fill("#email", mail);
    await dup.fill("#phone", ph);
    await dup.fill("#password", "Second2026pass");
    await dup.fill("#confirm", "Second2026pass");
    await dup.check("input[name=acceptTerms]"); await dup.check("input[name=acceptPrivacy]");
    await dup.click("form button[type=submit]");
    await dup.waitForSelector("form [role=alert]");
    return dup.locator("form [role=alert]").innerText();
  };
  check((await signUp(email, "933123456")).includes("already exists"), "same email again: refused (account already exists)");
  check((await signUp(`third-${RUN}@example.com`, "+44 7700 900123")).includes("valid Ethiopian"), "only +251 numbers accepted");
  check(sql(`select count(*) from public.profiles p join auth.users u on u.id = p.id where u.email = '${email}'`) === "0", "signing up grants no admin access");

  await p.goto(`${B}/account/login`);
  await p.fill("#email", email);
  await p.fill("#password", "Selam2026pass");
  since = Date.now();
  await p.click("form button[type=submit]");
  await p.waitForURL(/\/account\/verify/);
  check(sql(`select email_confirmed_at is null from auth.users where email = '${email}'`) === "t", "cannot sign in before confirming the email: a new code is sent instead");

  const code = await lastCode(email, since);
  check(/^\d{6}$/.test(code), "the email contains a 6-digit code");
  const other = p;
  await p.fill("[data-testid=sms-code]", code);
  await p.click("[data-testid=sms-submit]");
  await p.waitForURL(/\/\?welcome=1/);
  check((await other.locator("text=Your email is confirmed").count()) === 1, "the code confirms the email and signs in");
  check(sql(`select full_name || '|' || (accepted_terms_at is not null) from customer_accounts c join auth.users u on u.id = c.id where u.email = '${email}'`) === "Selamawit Tadesse|true",
    "account created with name and recorded terms acceptance");
  check(sql(`select c.phone from customer_accounts c join auth.users u on u.id = c.id where u.email = '${email}'`) === `+251${phoneLocal}`, "email confirmed: the +251 phone is now saved on the account");
  check((await signUp(`second-${RUN}@example.com`, `0${phoneLocal}`)).includes("already used by another account")
    && sql(`select count(*) from auth.users where email = 'second-${RUN}@example.com'`) === "0", "same phone with another email: refused");
  check(sql(`select count(*) from sms_codes where email = '${email}' and purpose = 'signup' and verified_at is not null`) === "1", "a code works only once");

  // ---- 2b. New accounts are "Under verification" until approved (browse only; no ordering)
  check((await other.locator("[data-testid=account-pending]").count()) === 1, "new account: “Under verification” notice after confirming");
  check(sql(`select approval_status from customer_accounts c join auth.users u on u.id = c.id where u.email = '${email}'`) === "pending", "new account waits for approval");
  sql(`select approve_invited_customer((select id from auth.users where email = '${email}'))`); // approved (Account approvals is tested in approval.smoke)

  // ---- 3. Sign in and order (terms required, details remembered)
  await p.context().clearCookies(); // signed in by the code above: sign in again with the password
  await loginCustomer(p, B, email, "Selam2026pass", "/checkout");
  await p.goto(B);
  await p.evaluate(() => {
    localStorage.setItem("cart:v1", JSON.stringify([{ type: "product", productId: "20000000-0000-0000-0000-000000000007", quantity: 1 }]));
    localStorage.setItem("checkout:prefs:v1", JSON.stringify({ method: "pickup", deliveryZoneId: null }));
  });
  await p.goto(`${B}/checkout`);
  await p.waitForSelector("text=Order summary");
  check((await p.inputValue("#fullName")) === "Selamawit Tadesse", "checkout prefilled with the account name");
  check((await p.locator(`text=Ordering as ${email}`).count()) === 1, "checkout shows which account is ordering");
  check(await p.locator("#phone").getAttribute("readonly") !== null, "checkout: the phone from sign-up is filled in and locked");
  check(await p.locator("button[type=submit]:has-text('Place order')").isDisabled(), "Place order disabled until terms are accepted");
  await p.check("label:has-text('I agree') input[type=checkbox]");
  await p.click("button[type=submit]:has-text('Place order')");
  await p.waitForURL(/order-success/);
  const orderId = p.url().split("/order-success/")[1];
  const userId = sql(`select id from auth.users where email = '${email}'`);
  check(sql(`select user_id from orders where id = '${orderId}'`) === userId, "order is linked to the customer's account");
  check(sql(`select customer_phone from orders where id = '${orderId}'`) === `+251${phoneLocal}`, "order uses the account's +251 phone");

  // ---- 4. My account: orders, owner access from another device, isolation
  await p.click("header button[aria-controls=account-menu]");
  check((await p.locator('#account-menu a[href="/account/orders"]').count()) === 1, "side menu links to My orders");
  await p.click('#account-menu a[href="/account/orders"]');
  await p.waitForURL(/\/account\/orders$/);
  check((await p.locator(`a[href="/order-success/${orderId}"]`).count()) === 1, "My orders lists the order (tap to open)");
  const dev2 = await (await b.newContext()).newPage();
  await loginCustomer(dev2, B, email, "Selam2026pass");
  await dev2.goto(`${B}/order-success/${orderId}`);
  check((await dev2.locator("text=Pay by bank transfer").count()) === 1 && (await dev2.locator("#receipt").count()) === 1,
    "owner opens their order and can pay from another device (no private link needed)");
  await dev2.goto(`${B}/contact`);
  check(!new URL(dev2.url()).pathname.startsWith("/account/login") && (await dev2.locator("[data-testid=footer-links]").count()) === 0,
    "signed-in customer: no Help / Contact in the footer (they are in the profile menu)");
  const strangerEmail = `stranger-${RUN}@example.com`;
  await ensureCustomer(strangerEmail, "Stranger2026x");
  const stranger = await (await b.newContext()).newPage();
  await loginCustomer(stranger, B, strangerEmail, "Stranger2026x");
  await stranger.goto(`${B}/order-success/${orderId}`);
  check((await stranger.locator("text=different account").count()) === 1 && (await stranger.locator("#receipt").count()) === 0, "another customer cannot open someone else's order (told it belongs to another account)");
  await stranger.goto(`${B}/account/orders`);
  check((await stranger.locator(`a[href="/order-success/${orderId}"]`).count()) === 0, "another customer's account does not list it");
  await stranger.goto(`${B}/admin/login`);
  await stranger.fill("#email", strangerEmail);
  await stranger.fill("#password", "Stranger2026x");
  await stranger.click("button[type=submit]");
  await stranger.waitForSelector("[role=alert]:has-text('does not have access')");
  check(true, "customer accounts cannot sign in to the admin dashboard");

  // ---- 5. Forgot / reset password
  const r = await (await b.newContext()).newPage();
  await r.goto(`${B}/account/forgot-password`);
  await r.fill("#email", email);
  since = Date.now();
  await r.click("form button[type=submit]");
  await r.waitForURL(/\/account\/verify/);
  await r.fill("[data-testid=sms-code]", await lastCode(email, since));
  await r.click("[data-testid=sms-submit]");
  await r.waitForURL(/\/account\/reset-password/);
  await r.fill("#password", "NewSelam2027pass");
  await r.fill("#confirm", "NewSelam2027pass");
  await r.click("form button[type=submit]");
  await r.waitForURL(/passwordChanged=1/);
  check(true, "password reset with the 6-digit code from the email");
  const r2 = await (await b.newContext()).newPage();
  await r2.goto(`${B}/account/login`);
  await r2.fill("#email", email);
  await r2.fill("#password", "Selam2026pass");
  await r2.click("form button[type=submit]");
  await r2.waitForSelector("[role=alert]:has-text('Incorrect')");
  await loginCustomer(r2, B, email, "NewSelam2027pass");
  check(true, "old password no longer works; new one does");
  await r2.goto(`${B}/account/forgot-password`);
  await r2.fill("#email", `nobody-${RUN}@example.com`);
  await r2.click("form button[type=submit]");
  await r2.waitForSelector("text=we sent it a code");
  check(true, "unknown email gets the same answer (no account enumeration)");

  // ---- 5b. Invitation (Supabase dashboard "Send invitation") → choose a password
  const invitee = `invitee-${RUN}@example.com`;
  const inv = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/invite`, {
    method: "POST",
    headers: { apikey: process.env.SUPABASE_SECRET_KEY, authorization: `Bearer ${process.env.SUPABASE_SECRET_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ email: invitee }),
  });
  check(inv.ok, `invitation sent (${inv.status})`);
  const invMsg = await (async () => {
    for (let i = 0; i < 40; i++) {
      const found = await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${invitee}"`)}`)).json();
      if (found.messages?.length) return (await fetch(`${MAIL}/api/v1/message/${found.messages[0].ID}`)).json();
      await sleep(500);
    }
  })();
  check(invMsg?.HTML.includes("invited to Abiye") && invMsg.HTML.includes("Accept invitation") && !/[\u1200-\u137F]/.test(invMsg.HTML), "invitation email is in English only");
  const invLink = invMsg.HTML.match(/href="([^"]*\/auth\/confirm[^"]*type=invite[^"]*)"/)?.[1]?.replace(/&amp;/g, "&");
  const ip = await (await b.newContext()).newPage();
  await ip.goto(invLink);
  await ip.waitForURL(/\/account\/reset-password/);
  await ip.fill("#password", "Invited2026pass");
  await ip.fill("#confirm", "Invited2026pass");
  await ip.click("form button[type=submit]");
  await ip.waitForURL(/\/account\/settings\?passwordChanged=1/);
  check(true, "invitation link lets the person choose a password and signs them in");
  check(sql(`select count(*) from public.profiles p join auth.users u on u.id = p.id where u.email = '${invitee}'`) === "0",
    "an invitation does not grant admin access");

  // ---- 6. Admin manages contact, social, terms → visible to customers
  const a = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await adminLogin(a, B, OWNER.email, OWNER.password);
  // Customers page lists registered accounts (even without orders), incl. unconfirmed sign-ups
  const pending = `pending-${RUN}@example.com`;
  await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/signup`, {
    method: "POST", headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, "content-type": "application/json" },
    body: JSON.stringify({ email: pending, password: "Pending2026x", data: { full_name: "Pending Person" } }),
  });
  await a.goto(`${B}/admin/customers?q=${encodeURIComponent(pending)}`);
  const midOf = (e) => sql(`select a.member_id from customer_accounts a join auth.users u on u.id = a.id where u.email = '${e}'`);
  check((await a.locator(`tr:has-text("${midOf(pending)}"):has-text("not confirmed")`).count()) === 1, "new sign-up without orders appears under App users → Customers as 'not confirmed'");
  await a.goto(`${B}/admin/customers?q=${encodeURIComponent(strangerEmail)}`);
  check((await a.locator(`tr:has-text("${midOf(strangerEmail)}")`).count()) === 1 && (await a.locator(`tr:has-text("${midOf(strangerEmail)}"):has-text("not confirmed")`).count()) === 0, "confirmed account with no orders is listed");
  await a.goto(`${B}/admin/customers?q=${encodeURIComponent(email)}`);
  await a.goto(`${B}/admin/customers/${sql(`select id from auth.users where email = '${email}'`)}`);
  const emailShown = (await a.locator(`text=${email}`).count()) >= 1;
  await a.click("nav[aria-label=Sections] a:has-text('Orders')");
  await a.waitForURL(/tab=orders/);
  check((await a.locator(`a[href="/admin/orders/${orderId}"]`).count()) === 1 && emailShown,
    "customer page shows their email and orders");

  const original = sql("select json_build_object('contact', (select value from website_settings where key='contact'), 'social', (select value from website_settings where key='social'), 'legal', (select value from website_settings where key='legal'))::text");
  await a.goto(`${B}/admin/settings?tab=contact`);
  const contact = a.locator("form:has(input[name=whatsapp])");
  await contact.locator("[data-testid=edit-unlock]").click();
  await contact.locator("input[name=phone]").fill("0911 00 11 22");
  await contact.locator("input[name=email]").fill("abiyeshop@gmail.com");
  await contact.locator("input[name=whatsapp]").fill("0911 00 11 22");
  await contact.locator("input[name=telegram]").fill("abiyeshop");
  await contact.locator("button[type=submit]").click();
  await a.waitForSelector('[data-sonner-toast]:has-text("Settings saved")');
  await a.goto(`${B}/admin/settings?tab=social`);
  const social = a.locator("form:has(input[name=instagram])");
  await social.locator("[data-testid=edit-unlock]").click();
  await social.locator("input[name=instagram]").fill("https://instagram.com/abiyeshop");
  await social.locator("input[name=tiktok]").fill("https://www.tiktok.com/@abiyeshop");
  await social.locator("input[name=facebook]").fill("https://facebook.com/abiyeshop");
  await social.locator("input[name=telegram]").fill("javascript:alert(1)");
  await social.locator("button[type=submit]").click();
  await a.waitForSelector('[data-sonner-toast]:has-text("Check")');
  check(true, "non-https social link refused");
  await social.locator("input[name=telegram]").fill("https://t.me/abiyeshop");
  await social.locator("button[type=submit]").click();
  // Don't rely on the toast (an earlier "Settings saved" may still be visible): wait for the data.
  for (let i = 0; i < 40 && sql("select value->>'instagram' from website_settings where key = 'social'") !== "https://instagram.com/abiyeshop"; i++) await sleep(250);

  await p.goto(`${B}/contact`);
  for (const [label, href] of [["Instagram", "https://instagram.com/abiyeshop"], ["TikTok", "https://www.tiktok.com/@abiyeshop"], ["Facebook", "https://facebook.com/abiyeshop"],
    ["Telegram", "https://t.me/abiyeshop"], ["Email", "mailto:abiyeshop@gmail.com"], ["WhatsApp", "https://wa.me/251911001122"], ["Phone", "tel:+251911001122"]]) {
    // Instagram, TikTok and Facebook open straight away; phone, email, Telegram and WhatsApp open a card with the action.
    const tile = p.locator(`[data-testid=contact-page] button[aria-label="${label}"]`);
    if (await tile.count()) {
      await tile.click();
      check((await p.locator("[data-testid=footer-contact-card] [data-testid=footer-contact-action]").getAttribute("href")) === href, `contact page: ${label} icon opens a card with ${href}`);
      await p.keyboard.press("Escape");
    } else check((await p.locator(`main a[href="${href}"]`).count()) === 1, `contact page links ${label}`);
  }
  check((await p.locator("main:has-text('How to pay')").count()) === 0 && (await p.locator("main >> text=1000000000000").count()) === 0,
    "contact page: no How to pay / bank accounts (they are shown at checkout and on the top-up page)");
  check((await p.locator("footer >> text=1000000000000").count()) === 0, "footer shows no bank details");

  // ---- About us: written in Admin → Settings → About us
  await a.goto(`${B}/admin/settings?tab=about`);
  const about = a.locator("form:has([data-testid=about-body])");
  await about.locator("[data-testid=edit-unlock]").click();
  await about.locator("input[name=title_en]").fill(`About Abiye ${RUN}`);
  await about.locator("[data-testid=about-body]").fill(`## Our story ${RUN}\n\n{name} was started to make shopping easy. <b>bold?</b>`);
  await about.locator("input[name=show_services]").uncheck();
  await about.locator("button[type=submit]").click();
  await a.waitForSelector('[data-sonner-toast]:has-text("Settings saved")');
  await p.goto(`${B}/about`);
  const aboutText = await p.locator("main").innerText();
  check(aboutText.includes(`About Abiye ${RUN}`) && (await p.locator(`h2:text("Our story ${RUN}")`).count()) === 1 && !aboutText.includes("{name}"),
    "About us text edited in admin appears on the website (title, sections, business name filled in)");
  check(aboutText.includes("<b>bold?</b>") && (await p.locator("main b").count()) === 0, "About us text is shown as plain text (no HTML)");
  check((await p.locator("main ul li h2").count()) === 0, "services list hidden when unticked");
  sql(`update website_settings set value = jsonb_build_object('title', jsonb_build_object('en','','am',''), 'body', jsonb_build_object('en','','am',''), 'show_services', true, 'show_why_us', true) where key = 'about'`);

  await a.goto(`${B}/admin/settings?tab=legal`);
  const legal = a.locator("form:has(textarea[name=terms_en])");
  await legal.locator("[data-testid=edit-unlock]").click();
  const termsEn = await legal.locator("textarea[name=terms_en]").inputValue();
  await legal.locator("textarea[name=terms_en]").fill(`${termsEn}\n\n## Exchanges ${RUN}\n\nItems can be exchanged within 3 days with the receipt. <script>alert(1)</script>`);
  await legal.locator("input[name=approved]").check();
  await legal.locator("button[type=submit]").click();
  await a.waitForSelector('[data-sonner-toast]:has-text("Settings saved")');
  await p.goto(`${B}/terms`);
  check((await p.locator(`h2:text("Exchanges ${RUN}")`).count()) === 1, "terms edited in admin appear on the website");
  check((await p.locator("text=<script>alert(1)</script>").count()) === 1 && !(await p.content()).includes("<script>alert(1)</script>"),
    "admin-entered markup shown as text, never executed");
  check((await p.locator("text=Draft — to be reviewed").count()) === 0, "approved terms no longer show the draft notice");
  await p.goto(`${B}/privacy`);
  check((await p.locator("h2").count()) >= 5, "privacy policy rendered from settings");

  // restore shared settings
  sql(`with o as (select '${original.replace(/'/g, "''")}'::json j)
       update website_settings w set value = (select (j -> w.key)::jsonb from o) where key in ('contact','social','legal')`);

  // ---- 7. Phone layout
  const m = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const wide = [];
  for (const path of ["/account/login", "/account/signup", "/contact", "/terms"]) {
    await m.goto(B + path);
    if (await m.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) wide.push(path);
  }
  check(wide.length === 0, `no horizontal overflow on phones (${wide.join(", ")})`);

  // ---- 8. Sign-in / create account design: switch, show password, strength bar
  await m.goto(`${B}/account/login?next=/checkout`);
  await m.click("[data-testid=auth-switch] a:has-text('Create account')");
  await m.waitForURL((u) => u.pathname === "/account/signup" && u.searchParams.get("next") === "/checkout");
  check(await m.locator("[data-testid=auth-switch] [aria-current=page]").innerText() === "Create account", "switch goes to Create account (keeps where to go next)");
  await m.fill("#password", "abc");
  const weak = await m.locator("[data-testid=password-strength]").getAttribute("data-score");
  await m.fill("#password", "Selam2026pass!x");
  const strong = await m.locator("[data-testid=password-strength]").getAttribute("data-score");
  check(weak === "0" && strong === "4", `strength bar: weak → strong (${weak} → ${strong})`);
  await m.click("button[aria-label='Show password'] >> nth=0");
  check(await m.locator("#password").getAttribute("type") === "text", "show password");
  check(await m.locator("#dateOfBirth").isVisible() === false, "birthday and sex folded away (optional)");

  check(errors.length === 0, `no page errors (${errors.slice(0, 2).join(" | ")})`);
  console.log(results.join("\n"));
  await b.close();
  if (results.some((x) => x.startsWith("FAIL"))) process.exit(1);
})().catch((e) => {
  console.log(results.join("\n"));
  console.error(e);
  process.exit(1);
});
