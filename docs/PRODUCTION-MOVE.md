# Production on abiyemart.com, test on abiye.site

The **current** Vercel project and Supabase database become **production** on **abiyemart.com**. A **new** Vercel project
and a **new** Supabase database become the **test** site on **abiye.site**. The code has no domain written in it: every
address comes from Vercel settings, so this is all done in the dashboards.

| | Production | Test |
|---|---|---|
| Addresses | www.abiyemart.com, ocs., operations., courier., business., hr., service.abiyemart.com | the same on abiye.site |
| GitHub branch | `main` | `phase-1-foundation` (new work lands here first) |
| Vercel | the current project | a new project, e.g. `abiye-test` |
| Supabase | the current project (Pro plan recommended: daily backups, never pauses) | a new project (Free is fine) |
| Resend | domain abiyemart.com | domain abiye.site |
| Telegram | the current bots and groups | separate test bots, or none |

**Rule that keeps it safe:** first *prepare* (add things, change nothing), then *switch* (one short step that can be
undone), then *check*, and only then build the test site.

---

## Phase 0 — Before you start (nothing changes)

1. Paste any SQL that is still waiting (0200) into the current Supabase.
2. Supabase (current project) → **Database → Backups**: make sure there is a recent backup. Upgrade to **Pro** if you
   are on Free (production should have daily backups).
3. **The way back.** Vercel hides sensitive values (lock icon), so they cannot be read or screenshotted. These are the
   abiye.site values to put back if Phase 3 has to be undone (and to give the test project in Phase 5):
   `APP_URL` = `https://www.abiye.site` · `CUSTOMER_HOST` = `www.abiye.site` · `STAFF_HOST` = `ocs.abiye.site` ·
   `SUPER_ADMIN_HOST` = `operations.abiye.site` · `COURIER_HOST` = `courier.abiye.site` · `BUSINESS_HOST` =
   `business.abiye.site` · `HR_HOST` = `hr.abiye.site` · `SERVICE_HOST` = `service.abiye.site` · `EMAIL_FROM` =
   `Abiye <orders@abiye.site>` (the sender address verified in Resend).
4. Know where the DNS for abiyemart.com is managed (the company you bought it from, or Cloudflare).
5. Pick a quiet hour: Phase 3 signs everybody out once.

## Phase 1 — A production branch (nothing visible changes)

1. GitHub → the repository → branch menu (shows `phase-1-foundation`) → type `main` → **Create branch main from
   phase-1-foundation**.
2. Vercel (current project) → **Settings → Environments → Production → Branch Tracking** (older screens:
   Settings → Git → Production Branch) → `main` → Save.

From now on: new work goes to `phase-1-foundation`. Production changes only when you merge into `main`
(GitHub → **Pull requests → New → base: main, compare: phase-1-foundation → Create → Merge**).
The live site keeps running exactly as before.

## Phase 2 — Prepare abiyemart.com (nothing switches yet)

1. **Vercel (current project) → Settings → Domains → Add**, one by one (environment: Production):
   `abiyemart.com`, `www.abiyemart.com`, `ocs.abiyemart.com`, `operations.abiyemart.com`, `courier.abiyemart.com`,
   `business.abiyemart.com`, `hr.abiyemart.com`, `service.abiyemart.com`.
   Set `abiyemart.com` to **redirect to `www.abiyemart.com`** (the same as abiye.site → www.abiye.site today).
2. At the abiyemart.com DNS provider, add exactly the records Vercel shows for each (an **A** record for
   `abiyemart.com`, **CNAME** records for the others). Wait until every domain says **Valid Configuration**.
   Until Phase 3 these addresses just show the shop — harmless.
3. **Resend → Domains → Add domain** `abiyemart.com` → add its DNS records (SPF, DKIM, MX) at the DNS provider → wait for
   **Verified**. Then **API Keys → Create API key** (Sending access, domain abiyemart.com). Keep it for Phase 3
   (only in Resend / Vercel — never in a chat).
4. **Supabase (current) → Authentication → URL Configuration → Redirect URLs → Add** (keep the abiye.site ones for now):
   `https://www.abiyemart.com/**`, `https://abiyemart.com/**`, `https://ocs.abiyemart.com/**`,
   `https://operations.abiyemart.com/**`, `https://courier.abiyemart.com/**`, `https://business.abiyemart.com/**`,
   `https://hr.abiyemart.com/**`, `https://service.abiyemart.com/**`.

## Phase 3 — Switch production to abiyemart.com (about 10 minutes)

1. **Vercel (current) → Settings → Environment Variables (Production).** In each value, replace `abiye.site` with
   `abiyemart.com` and change nothing else (if it was `www.abiye.site` it becomes `www.abiyemart.com`):
   `APP_URL`, `CUSTOMER_HOST`, `STAFF_HOST`, `SUPER_ADMIN_HOST`, `COURIER_HOST`, `BUSINESS_HOST`, `HR_HOST`,
   `SERVICE_HOST`, `EMAIL_FROM` (e.g. `Abiye <orders@abiyemart.com>`).
   `RESEND_API_KEY` = the new abiyemart.com key from Phase 2.
   If `VAPID_SUBJECT` contains an @abiye.site email, change it to an email that works.
2. **Deployments → newest Production deployment → ⋯ → Redeploy.** Wait until it is **Ready**.
3. **Supabase (current) → Authentication → URL Configuration → Site URL** = `https://www.abiyemart.com`.
4. **Supabase → Authentication → Emails → Templates**: paste the five templates from the repository
   (`supabase/templates/confirm.html`, `invite.html`, `magic_link.html`, `email_change.html`, `recovery.html`).
   They now take the address from the Site URL, so they work on both sites.
   **Supabase → Authentication → Emails → SMTP Settings** (if you send through Resend): sender email
   `orders@abiyemart.com`, password = the new Resend key.
5. **Vercel → Settings → Domains**: edit each abiye.site domain → **Redirect to** its abiyemart.com twin (308):
   `abiye.site` and `www.abiye.site` → `www.abiyemart.com`, `ocs.abiye.site` → `ocs.abiyemart.com`, and so on.
   Old links and bookmarks keep working until Phase 5.
6. **operations.abiyemart.com → Admin → Notifications → Monitoring → Start monitoring** (Supabase must call the new
   address). **Grafana** → the metrics data source → URL `https://www.abiyemart.com/api/metrics`.
   The Telegram shop bot moves itself to the new address with its next message.

**Undo (only if something is wrong):** put the abiye.site values from Phase 0 step 3 back, Redeploy, Site URL back to
`https://www.abiye.site`, remove the redirects from step 5.

## Phase 4 — Check production

- `https://operations.abiyemart.com/admin` → you sign in (password + authenticator code). **Admin → Security → Site
  health**: all green.
- `https://www.abiyemart.com` → place a small order; the email comes from @abiyemart.com and its links open abiyemart.com.
- A courier signs in at courier.abiyemart.com; a shop user at business.abiyemart.com; HR at hr.abiyemart.com;
  Team chat at service.abiyemart.com.
- Telegram alerts arrive and their "Open in admin" links open abiyemart.com.
- **Admin → Settings**: search your own texts (About us, contact, terms, privacy, social links) for "abiye.site".
  Contact emails like `support@abiye.site` need a mailbox on abiyemart.com first.
- What people notice: everyone signs in once more (passwords and codes stay); installed apps and phone notifications
  are set up again on the new address. Orders, accounts, balances and history are unchanged.

## Phase 5 — Build the test site on abiye.site

1. **Supabase → New project** `abiye-test` (same region). **SQL Editor** → paste all of
   `supabase/production-setup.sql` → Run (once).
2. **Copy settings and catalog:** in the **production** Supabase SQL Editor, run
   `supabase/tools/copy-settings-to-test.sql`. It only reads and returns one cell with a script: copy all of it, paste it
   into the **test** SQL Editor → Run. The last line should return `true`. (It refuses to run on any database that has
   products or orders, so it can never overwrite production. Pictures stay in production; people, orders, shops and
   bank accounts are not copied.)
3. **Test Supabase → Authentication**: Site URL `https://www.abiye.site`; Redirect URLs = the abiye.site ones (as listed
   in Phase 2 step 4, with abiye.site); the same five email templates; the same sign-in settings as production
   (open each Authentication page in both projects side by side: email sign-in, confirm email, MFA / authenticator,
   rate limits, SMTP). For SMTP use a Resend key for **abiye.site** (Resend → API Keys → Create, domain abiye.site).
4. **First Super Admin in test:** test Supabase → Authentication → Users → Add user (your email, strong password,
   Auto Confirm) → SQL Editor:
   `select public.bootstrap_super_admin((select id from auth.users where email = 'you@example.com'), 'Your Name');`
5. **Vercel (current = production) → Settings → Domains**: **remove** every abiye.site domain (the redirects).
6. **Vercel → Add New → Project** → import the same GitHub repository → name `abiye-test`. Settings → Environments →
   Production → Branch Tracking → `phase-1-foundation`. **Environment Variables:** add the same names as production,
   with these differences:
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` → from the **test**
     Supabase project (Project Settings → API).
   - `APP_URL`, the seven `…_HOST` values, `EMAIL_FROM` → the abiye.site values listed in Phase 0 step 3.
   - `RESEND_API_KEY` → the abiye.site key. `CRON_SECRET` → a new random value.
   - `TELEGRAM_*` → test bots and test groups, or leave them out (no Telegram in test).
   - `NEW_RELIC_LICENSE_KEY` → leave out (keeps test numbers out of production's charts).
   - Everything else (`CLOUDMERSIVE_API_KEY`, `VAPID_*`, `BIOMETRIC_LOGIN`, …) → the same as production.
7. `abiye-test` → Settings → **Domains** → add the abiye.site domains (`abiye.site` → redirect to `www.abiye.site`,
   `www.abiye.site`, `ocs.`, `operations.`, `courier.`, `business.`, `hr.`, `service.abiye.site`). The DNS records are
   already there. **Deployments → Redeploy.**
8. Check: sign in at operations.abiye.site with the test Super Admin; the shop at www.abiye.site shows your
   departments and categories (no products yet).

## Phase 6 — Afterwards

- **New work:** I push to `phase-1-foundation` → you try it on abiye.site → merge into `main` → abiyemart.com.
- **Database changes:** paste each new SQL into the **test** Supabase first, then into **production** when you merge.
- **Clean production:** the test orders, customers and shops made while building can be removed with a SQL written for
  exactly the accounts you name (ask for it; it shows what it will delete before deleting).
- **Fingerprint sign-in (later):** when you link it up, production uses `abiyemart.com` as the Relying Party ID and
  courier.abiyemart.com / business.abiyemart.com as origins (see `supabase/config.toml`); test keeps abiye.site.
- **Android apps** (if published): build them again for the abiyemart.com addresses (`docs/ANDROID_APPS.md`).
