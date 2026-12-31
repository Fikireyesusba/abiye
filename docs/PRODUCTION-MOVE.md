# Production on abiyemart.com (new), test on abiye.site (the current setup)

Everything built so far is test data. So the **current** Vercel project, Supabase database, users and Super Admin stay
exactly as they are and simply **become the test site** on **abiye.site**. **Production** is built **new and clean** on
**abiyemart.com**. Nothing on abiye.site has to change, so nothing can break while production is built.

| | Test (current, unchanged) | Production (new) |
|---|---|---|
| Addresses | www.abiye.site, ocs., operations., courier., business., hr., service.abiye.site | the same on abiyemart.com |
| GitHub branch | `phase-1-foundation` — new work lands here first | `main` |
| Vercel | the current project | new project, e.g. `abiye-production` (Pro plan: Hobby is not for business use) |
| Supabase | the current project (can stay Free) | new project, e.g. `abiye-production` (Pro plan: daily backups, never pauses) |
| Resend | domain abiye.site | domain abiyemart.com |
| Telegram | the current bots and groups | new bots and groups (one bot can only serve one website) |
| Users | all current test users, including the current Super Admin | none — a new Super Admin, then real staff |

The code has no domain written in it: every address comes from Vercel settings.

---

## Step 1 — GitHub: a production branch
GitHub → repository → branch button (`phase-1-foundation`) → type `main` → **Create branch main from phase-1-foundation**.
The current Vercel project keeps building `phase-1-foundation` (nothing changes for abiye.site).

## Step 2 — Supabase: the production database
1. Supabase → **New project**: name `abiye-production`, the **same region** as the current project, a strong database
   password (keep it in a password manager — it is not needed anywhere else). Plan **Pro**.
2. **SQL Editor → New query** → paste all of `supabase/production-setup.sql` → **Run** (once). It contains every
   migration (tables, security, storage buckets, scheduled jobs) and the department / category starter — no people, no
   sample products.
3. **Copy your settings and catalog from test:** in the **current (test)** project's SQL Editor run
   `supabase/tools/copy-settings-to-test.sql` (it only reads). Copy the one cell it returns, paste it into the
   **production** SQL Editor → Run. The last line returns `true`. (It copies website texts, fees, zones, departments,
   categories, help articles, Fiki, careers page, ticket templates, terms and roles — no people, orders, shops, bank
   accounts or pictures. It refuses to run on a database that has products or orders.)

## Step 3 — Resend: email from abiyemart.com
Resend → **Domains → Add domain** `abiyemart.com` → it shows DNS records (SPF, DKIM, MX). Add them in Step 5, then wait
for **Verified**. **API Keys → Create API key** (Sending access, domain abiyemart.com) — paste it only into Vercel and
Supabase, never in a chat.

## Step 4 — Vercel: the production project
1. Vercel → **Add New → Project** → import the same GitHub repository → name `abiye-production`.
   **Settings → Environments → Production → Branch Tracking** → `main`.
2. **Settings → Domains → Add**: `abiyemart.com` (redirect to `www.abiyemart.com`), `www.abiyemart.com`,
   `ocs.abiyemart.com`, `operations.abiyemart.com`, `courier.abiyemart.com`, `business.abiyemart.com`,
   `hr.abiyemart.com`, `service.abiyemart.com`. Vercel shows a DNS record for each (Step 5).
3. **Database:** connect the **production** Supabase project through the Supabase integration (Storage / Integrations →
   Supabase → `abiye-production`), or add these three by hand from Supabase → Project Settings → API:
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`.
   Never connect the production project to the test database or the other way round.
4. **Environment Variables (Production):**

   | Name | Value |
   |---|---|
   | `APP_URL` | `https://www.abiyemart.com` |
   | `CUSTOMER_HOST` | `www.abiyemart.com` |
   | `STAFF_HOST` | `ocs.abiyemart.com` |
   | `SUPER_ADMIN_HOST` | `operations.abiyemart.com` |
   | `COURIER_HOST` | `courier.abiyemart.com` |
   | `BUSINESS_HOST` | `business.abiyemart.com` |
   | `HR_HOST` | `hr.abiyemart.com` |
   | `SERVICE_HOST` | `service.abiyemart.com` |
   | `EMAIL_FROM` | `Abiye <orders@abiyemart.com>` |
   | `RESEND_API_KEY` | the abiyemart.com key from Step 3 (sensitive) |
   | `CRON_SECRET` | a new long random value (sensitive) |
   | `CLOUDMERSIVE_API_KEY` | the same as test (virus scan of uploads) |
   | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | the same as test, or new ones (`docs/DEPLOYMENT.md` §10) |
   | `BIOMETRIC_LOGIN` | the same as test, if set |
   | `TELEGRAM_*` | later (Step 8) |
   | `NEW_RELIC_LICENSE_KEY` | later (Step 9) |
5. **Deployments → Redeploy** after the variables are in.

## Step 5 — DNS for abiyemart.com
At the company that manages abiyemart.com's DNS, add every record Vercel (Step 4.2) and Resend (Step 3) show. Wait until
Vercel shows **Valid Configuration** for all eight addresses and Resend shows **Verified**.

## Step 6 — Supabase production: sign-in settings
Open each page in the test and production projects side by side and make production the same, except the addresses:
- **Authentication → URL Configuration:** Site URL `https://www.abiyemart.com`; Redirect URLs `https://www.abiyemart.com/**`,
  `https://abiyemart.com/**`, `https://ocs.abiyemart.com/**`, `https://operations.abiyemart.com/**`,
  `https://courier.abiyemart.com/**`, `https://business.abiyemart.com/**`, `https://hr.abiyemart.com/**`,
  `https://service.abiyemart.com/**`.
- **Emails → Templates:** paste the five files from `supabase/templates/` (`confirm`, `invite`, `magic_link`,
  `email_change`, `recovery`) with the same subjects as test. They use the Site URL, so the same files work on both.
- **Emails → SMTP Settings:** host `smtp.resend.com`, port `465`, user `resend`, password = the abiyemart.com key,
  sender `orders@abiyemart.com`, name `Abiye`.
- **Sign In / Providers** (email on, confirm email as in test), **Multi-factor** (authenticator app on), **Rate limits**:
  as in test.

## Step 7 — The production Super Admin
1. Supabase (production) → **Authentication → Users → Add user → Create new user**: your email, a strong password,
   tick **Auto Confirm User**.
2. **SQL Editor:** `select public.bootstrap_super_admin((select id from auth.users where email = 'you@example.com'), 'Your Name');`
3. Sign in at `https://operations.abiyemart.com/admin/login` and set up the authenticator app.
4. **Admin → Settings:** check the copied texts (contact email and phone, About us, terms, privacy, social links) and
   replace anything that says abiye.site. Add the real **bank accounts** (they are not copied).

## Step 8 — Telegram for production
One bot can only send to one website's webhook, so production gets its own bots: in Telegram, **@BotFather → /newbot**
for each one you use, add each bot to a new production group, then put the tokens and chat ids into the production
Vercel project with the same names as in test (`TELEGRAM_*`). Redeploy. Admin → Notifications → **Send test** for each.

## Step 9 — Monitoring for production
`NEW_RELIC_LICENSE_KEY` in the production Vercel project → Redeploy → **Admin → Notifications → Monitoring → Start
monitoring**. Grafana: a data source with `https://www.abiyemart.com/api/metrics` and a new token
(`docs/GRAFANA.md`). The test site can keep its own, or stop monitoring.

## Step 10 — Check production end to end
- `operations.abiyemart.com/admin` → **Admin → Security → Site health**: all green.
- `www.abiyemart.com` → a real small order with a test account → pay → the receipt and emails arrive from @abiyemart.com.
- Create a courier and a shop user; they sign in at courier. / business.abiyemart.com.
- Then add the real products, shops, couriers and staff.

## Afterwards — how we work
- I push new work to `phase-1-foundation` → you try it on **abiye.site**.
- Ready for customers: GitHub → **Pull requests → New** → base `main`, compare `phase-1-foundation` → **Create → Merge**
  → abiyemart.com updates.
- Database changes: paste each new SQL into the **test** Supabase first; paste the same into **production** when you merge.
- Fingerprint sign-in (later): production uses Relying Party ID `abiyemart.com` with origins courier.abiyemart.com and
  business.abiyemart.com (`supabase/config.toml`); test keeps abiye.site.
- Android apps (if published): build them for the abiyemart.com addresses (`docs/ANDROID_APPS.md`).
