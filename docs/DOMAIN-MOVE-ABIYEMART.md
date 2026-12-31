# Moving from abiye.site to abiyemart.com

One site, as today: the **same** Vercel project, Supabase database, users and settings — only the addresses change.
The code has no domain written in it: every address comes from Vercel settings, so this is all done in the dashboards.
abiye.site stays connected at the end and forwards everyone to abiyemart.com, so old links keep working.

| Old | New | Who |
|---|---|---|
| www.abiye.site | **www.abiyemart.com** | customers |
| ocs.abiye.site | **ocs.abiyemart.com** | managers / staff |
| operations.abiye.site | **operations.abiyemart.com** | Super Admin |
| courier.abiye.site | **courier.abiyemart.com** | couriers |
| business.abiye.site | **business.abiyemart.com** | partner shops |
| hr.abiye.site | **hr.abiyemart.com** | HR portal |
| service.abiye.site | **service.abiyemart.com** | service portal, Team chat |

**Order that keeps it safe:** prepare (Steps 1–4: only add things) → switch (Step 5: one short step that can be undone)
→ forward the old addresses (Step 6) → check (Step 7).

---

## Step 1 — Vercel: add the new addresses (nothing changes yet)
Vercel → project → **Settings → Domains → Add**, one by one (Production):
`abiyemart.com`, `www.abiyemart.com`, `ocs.abiyemart.com`, `operations.abiyemart.com`, `courier.abiyemart.com`,
`business.abiyemart.com`, `hr.abiyemart.com`, `service.abiyemart.com`.
Set `abiyemart.com` to **redirect to `www.abiyemart.com`** (as abiye.site → www.abiye.site today).
Vercel shows a DNS record for each (Step 2). Until Step 5 these addresses just show the shop — harmless.

## Step 2 — DNS: point abiyemart.com at Vercel
At the company that manages abiyemart.com's DNS, add exactly the records Vercel shows (an **A** record for
`abiyemart.com`, **CNAME** records for the others). Wait until all eight say **Valid Configuration** in Vercel.

## Step 3 — Resend: email from abiyemart.com
Resend → **Domains → Add domain** `abiyemart.com` → add its DNS records (SPF, DKIM, MX) at the same DNS company → wait for
**Verified**. Then **API Keys → Create API key** (Sending access, domain abiyemart.com). It goes only into Vercel and
Supabase in Step 5 — never into a chat. Keep abiye.site verified in Resend until Step 7 is done.

## Step 4 — Supabase: allow sign-in links on the new addresses
Supabase → **Authentication → URL Configuration → Redirect URLs → Add** (keep the abiye.site ones for now):
`https://www.abiyemart.com/**`, `https://abiyemart.com/**`, `https://ocs.abiyemart.com/**`,
`https://operations.abiyemart.com/**`, `https://courier.abiyemart.com/**`, `https://business.abiyemart.com/**`,
`https://hr.abiyemart.com/**`, `https://service.abiyemart.com/**`.

## Step 5 — Switch (about 10 minutes; everyone signs in once more afterwards)
1. Vercel → **Settings → Environment Variables (Production)** → edit each (⋯ → Edit) and enter the new value:

   | Name | New value | Old value (to go back) |
   |---|---|---|
   | `APP_URL` | `https://www.abiyemart.com` | `https://www.abiye.site` |
   | `CUSTOMER_HOST` | `www.abiyemart.com` | `www.abiye.site` |
   | `STAFF_HOST` | `ocs.abiyemart.com` | `ocs.abiye.site` |
   | `SUPER_ADMIN_HOST` | `operations.abiyemart.com` | `operations.abiye.site` |
   | `COURIER_HOST` | `courier.abiyemart.com` | `courier.abiye.site` |
   | `BUSINESS_HOST` | `business.abiyemart.com` | `business.abiye.site` |
   | `HR_HOST` | `hr.abiyemart.com` | `hr.abiye.site` |
   | `SERVICE_HOST` | `service.abiyemart.com` | `service.abiye.site` |
   | `EMAIL_FROM` | `Abiye <orders@abiyemart.com>` | `Abiye <orders@abiye.site>` |
   | `RESEND_API_KEY` | the new abiyemart.com key (Step 3) | the old key (still in Resend) |

   If `VAPID_SUBJECT` contains an @abiye.site email, change it to an email that works.
2. **Deployments → newest Production deployment → ⋯ → Redeploy.** Wait until it is **Ready**.
3. Supabase → **Authentication → URL Configuration → Site URL** = `https://www.abiyemart.com`.
4. Supabase → **Authentication → Emails → Templates**: paste the five files from the repository's `supabase/templates/`
   folder (`confirm.html`, `invite.html`, `magic_link.html`, `email_change.html`, `recovery.html`). They take the
   address from the Site URL now, so they show abiyemart.com.
5. Supabase → **Authentication → Emails → SMTP Settings** (if it sends through Resend): sender `orders@abiyemart.com`,
   password = the new Resend key.

**Undo (only if something is wrong):** put the old values back, Redeploy, Site URL back to `https://www.abiye.site`.

## Step 6 — Forward the old addresses (the owner chose to delete them instead: old abiye.site links stop working)
Vercel → **Settings → Domains** → each abiye.site domain → **Edit → Redirect to** (308 permanent):
`abiye.site` and `www.abiye.site` → `www.abiyemart.com`, `ocs.abiye.site` → `ocs.abiyemart.com`,
`operations.abiye.site` → `operations.abiyemart.com`, `courier.abiye.site` → `courier.abiyemart.com`,
`business.abiye.site` → `business.abiyemart.com`, `hr.abiye.site` → `hr.abiyemart.com`,
`service.abiye.site` → `service.abiyemart.com`. Keep abiye.site registered and connected so old links keep working.

## Step 7 — Reconnect the services that call the site, then check
- **operations.abiyemart.com → Admin → Notifications → Monitoring → Start monitoring** (Supabase calls the site every
  minute and must use the new address).
- **Grafana** → the metrics data source → URL `https://www.abiyemart.com/api/metrics`.
- The **Telegram** shop bot moves itself to the new address with its next message; check that alerts arrive and that
  "Open in admin" links open abiyemart.com.
- `https://operations.abiyemart.com/admin` → sign in (password + authenticator code) → **Admin → Security → Site health**:
  all green.
- `https://www.abiyemart.com` → a small test order → the emails come from @abiyemart.com and their links open abiyemart.com.
- A courier signs in at courier.abiyemart.com, a shop user at business.abiyemart.com, HR at hr.abiyemart.com, Team chat
  at service.abiyemart.com.
- **Admin → Settings**: search your own texts (About us, contact, terms, privacy, social links) for "abiye.site" and
  change them. Contact emails like `support@abiye.site` need a mailbox on abiyemart.com first.
- Last: remove the abiye.site Redirect URLs from Supabase (Step 4) and, when nothing sends from it any more, the
  abiye.site domain from Resend.

## What people notice
- Everyone signs in once more on the new address (sign-ins belong to an address). Passwords and authenticator codes
  stay the same.
- Installed apps: remove the old one and install again from the new address; phone notifications are switched on again.
- Orders, accounts, balances, promotions and history are unchanged (same database).
- Later: fingerprint sign-in uses Relying Party ID `abiyemart.com` (`supabase/config.toml`); published Android apps are
  rebuilt for the abiyemart.com addresses (`docs/ANDROID_APPS.md`).
