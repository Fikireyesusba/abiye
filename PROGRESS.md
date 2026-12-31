# Project Progress

Living tracker so work can continue across sessions. **Update this file at the end of every work session.**

- Architecture & plan: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- Setup & deployment: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)







## Domain move abiye.site → abiyemart.com (done — live)

- Owner decided: one site (no separate test environment, for cost). `docs/DOMAIN-MOVE-ABIYEMART.md`: add domains → DNS → Resend → Supabase redirect URLs → switch env vars (old values listed for undo) + Site URL + templates + SMTP → forward abiye.site → restart monitoring, Grafana URL, checks.
- 31.12.2026: switched (Vercel env vars, Redeploy); operations.abiyemart.com works. Owner chose to delete the abiye.site domains instead of forwarding them. Admin help and the HR portal page now show abiyemart.com addresses.
- Fix: `EMAIL_FROM` / `RESEND_API_KEY` pasted with a space, line break or quotes were ignored ("[env] ignoring invalid optional settings: EMAIL_FROM") → admin sign-in codes not sent. Both are now trimmed (and EMAIL_FROM unquoted); unit test added.
- After the move: Super Admin sign-in email changed from @abiye.site (mailbox gone) to a working address; monitoring restarted (www.abiyemart.com); Grafana scrape job URL + new token saved — alerts stopped. Still to check: Reconnect shops bot, staff with @abiye.site sign-in emails, Admin → Settings texts, old Supabase redirect URLs.
- `supabase/tools/copy-settings-to-test.sql` kept for later (copies settings/catalog into a new empty database).
- `supabase/tools/copy-settings-to-test.sql`: run in production (read-only) → prints a script for the new test database (website settings except monitoring, zones, departments, categories, KB, Fiki, careers page, ticket templates, terms, extra roles + role permissions by key; no people/orders/shops/banks/images). The script refuses to run where products or orders exist. Tested locally on a fresh schema copy, twice: counts match.
- Supabase auth email templates: footer link is now `{{ .SiteURL }}` (was www.abiye.site), so one set works for both projects.

## Team chat: hide a direct message (0200)

- Migration **0200** `20261231000200_chat_hide_direct.sql`: `chat_members.hidden_at`; `chat_hide_direct(room, hidden)` (direct chats only, own row only, marks read); `chat_my_rooms` leaves out hidden direct chats until a newer message; `chat_direct` (Message again) un-hides.
- UI: × on each direct message in the side bar (on hover; always on phones) → `hideDirectChat`; "Hide conversation" in the direct chat header (confirm) → back to /service/chat. Nothing is deleted; the other person still sees it.
- Tests: db `…_chat_hide_direct_test.sql` (11); e2e team-chat 34/34, chat-mentions 24/24, chat-directory 11/11. Help: team-chat.md (+ manifest source 0200).
- **Owner:** paste 0200.

## Home: one tap on a category opens it (no migration)

- "Shop by Category" cards are now links straight to the department page (all its products, with its sub-categories as chips at the top). The drop-down panel (Back, "All …", sub-category pills) is gone; `HomeBrowse` is a plain server component. Unused `home.allOf` text removed.
- Tests: storefront, departments e2e pass.

## Fiki: professional chat, step-by-step search, common questions (no migration)

- `support-chat.tsx` redesigned (all three apps + website visitors): header with avatar, green online dot, "Help assistant · Online" (shows "Searching the help center" while searching); welcome screen (big avatar, greeting, **Common questions** = Admin → Knowledge base → Fiki → Suggested questions, which were stored but never shown; "Browse the help center"); cards for answers (source article header, section, "Read the full article"), related articles as pills, "Checked N articles in N s" under answers; typing dots; note under the text box.
- **Search time:** a question takes 5–10 s (2–3.5 s to open an article picked from a list); `ResearchCard` shows steps with a progress bar: understanding → "Searching N articles (M sections)" → reading the best matches (titles appear) → preparing the answer. Greetings / thank-yous / errors answer in ~1 s. The server call runs during the wait (no extra server cost). Browsers driven by tests (`navigator.webdriver`) skip the wait.
- `fikirSend` / `fikirVisitorSend` return `searched: { articles, sections }`; `fikirSuggestions()` in `load.ts`. New `fikirSupport` texts (EN + AM).
- New answers scroll into view from their start.
- Tests: e2e fikir 74/74 (welcome + common questions, and a real-timing run: steps, article count, reading list, 5–10 s, "Checked … in … s"), ads 56/56. Help: knowledge-base.md.

## Home page: "Shop for" removed

- Home keeps only **Shop by Category** (department → sub-categories). "Shop for: Women / Men / Kids" is gone from the home page (`HomeBrowse`, `(shop)/page.tsx`); the Women / Men / Kids chips stay on department pages and `/shop?for=…`. Message key `home.shopFor` removed. No migration.
- Owner note: the live shop has three overlapping fashion departments (Fashion from 0199, Fashion & Clothing, Shoes & Footwear) — suggested hiding "Fashion".
- Tests: storefront e2e passes (no Shop for on home, chips on department page).

## Shop departments and categories (0199 — live in Supabase)

- Migration **0199** `20261231000199_shop_departments_categories.sql` (data only): 8 new departments, **hidden** — Fashion, Home & Kitchen, Groceries, Baby & Kids, Health & Wellness, Sports & Fitness, Books & Stationery, Car & Motorbike — each with a top category and 3–8 sub-categories (English + Amharic; Amharic to be checked by a native speaker). Cosmetics + 3 (Nail care, Bath & body, Men's grooming), Electronics + 5 (Tablets, Laptops & computers, TV & audio, Smartwatches & wearables, Phone cases & covers). Existing keys / slugs are skipped; nothing renamed or deleted. Cosmetics / Electronics top categories use the starter ids when missing (fresh databases).
- Owner switches a department on in Admin → Categories → Departments when it has products.
- Tests: db `…_shop_departments_test.sql`; the old departments test now uses a "garden" example; e2e departments, storefront pass.
- **Owner:** paste 0199.

## Team chat: emoji picker

- 🙂 button next to the message box (`src/components/chat/emoji-picker.tsx`): ~150 built-in emojis in groups (Smileys, Gestures, Hearts & symbols, Work, Food & more), recently used first (this browser); inserts at the cursor. Emoji-only messages (1–3) are shown big. Emojis are plain text: no migration, no outside service.
- Tests: chat-mentions 24/24 (picker, recent, big emoji), team-chat 28/28. Help: team-chat.

## Team chat: received on the left, sent on the right

- `ChatRoomView` shows messages as bubbles: received on the left with the sender's initials and name, my own on the right in the primary colour (no name). Grouping, edit / remove, mentions (amber outline when a received message mentions me) unchanged. No migration.
- Tests: chat-mentions 21/21 (adds left / right position checks), team-chat 28/28. Help: team-chat.

## Careers moved to the HR portal (0198 — live in Supabase)

- Careers (job openings + the website's Careers page) is now **HR portal → Careers** (`src/app/hr/careers`), no longer in the admin portal menu. `/admin/careers` redirects there (old links and bookmarks).
- Access stays **careers.manage** only (Super Admin has it; give it in Permissions to the HR set or a recruiter). The HR menu shows Careers only with it; someone with only careers.manage (no hr.manage, no employee record) lands on Careers.
- Migration **0198** `20261231000198_careers_in_hr_portal.sql`: HR portal sessions (which carried only hr.manage) now also carry careers.manage — `private.has_permission`, `private.can_view`, `my_admin_context`. Nobody gains a permission.
- "Open the Careers page" / "View" links point to the shop address. Search index and help (careers, hr-portal, permissions-model, system-overview) updated.
- Tests: db portal_sessions (+2); e2e careers 33/33 (incl. no-permission and careers-only accounts), hr-self-service 21/21. hr-portal stops at the photo upload locally because the virus scanner isn't running here (not related).
- **Owner:** paste 0198.

## Team chat: @mentions and mention sound (0197 — live in Supabase)

- Type **@** (or the @ button) in a conversation: a list of its members (and **@all** in channels and groups); arrow keys + Enter or click. Full names typed by hand work too. Sent as tokens `<@profile-id>` / `<@all>`, shown as @Name (`src/lib/chat/mentions.ts`); editing shows @Name again.
- Migration **0197** `20261231000197_chat_mentions.sql`: table `chat_mentions` (RLS, no direct access), `private.chat_record_mentions()` (members only, never the author; @all not in direct chats), `chat_send` / `chat_edit` record mentions, `chat_my_rooms` adds `mentions` + `last_mention`, `chat_room` adds `me` + per-message `mention`.
- Notifier (every service portal page): new message → message tone; mention → a different **mention tone** + pop-up "X mentioned you / @all in …" with Open, and a desktop notification when the tab is hidden and **Desktop alerts for @mentions** is on. Sidebar: orange @ badge + "… mentions"; messages that mention me have an orange bar.
- Tests: db `…_chat_mentions_test.sql`; e2e `chat-mentions` (19); team-chat 28/28, chat-directory 11/11. Help: team-chat, app-sounds.
- **Owner:** paste 0197.

## Staff reset a forgotten password by email (0196 — live in Supabase)

- Before: the "reset with a code" link sent codes only to Courier / Business app accounts; office staff and the Super Admin got the neutral "code sent" screen and nothing arrived.
- Now `/admin/password` on the staff / Super Admin addresses opens **forgot password** (`StaffResetForm`, `src/lib/auth/staff-reset-actions.ts`): work email → 6-digit code by email (same neutral answer for unknown emails) → email code + **authenticator code** (required when the account has one; checked first with a throw-away server-made session from an unsent magic link) + new password → signed out everywhere, lock opened, Activity log `password_reset_by_code` (`app_reset_done`). "Know your password?" keeps the old change form (`?by=staff`). Courier / Business addresses unchanged.
- Migration **0196** `20261231000196_staff_password_reset.sql`: `staff_reset_account(email)` (service role) → active office staff account, role, has_totp.
- Tests: db `…_staff_reset_test.sql`; e2e `staff-reset` (13); courier 112/112, app-codes 23/23. Help: staff.
- **Owner:** paste 0196.

## Team chat only in the service portal

- The admin portal (Super Admin and OCS) no longer shows **Team chat** in its menu or plays the chat message tone; the chat and its Directory are only in the service portal. Old `/admin/chat` links still forward there.
- Tests: team-chat 28/28 (checks no admin menu item), chat-directory 11/11. Help: team-chat, system-overview.

## Directory in the team chat (0195 — live in Supabase)

- **Service portal → Directory** (menu + chat side bar, `/service/chat/directory`): a list (name, job title, team, email, phone; a row opens the work contact card) — photo, job title, level, team, role, manager (link to their card), people reporting, work email (= sign-in email), phone (shown to all staff, owner's choice), location, about, start date, presence (available / break / meeting / lunch / not working / on leave until …). Search (name, title, team, role, location, email, phone digits) and team filter; **Message** (direct chat), **Email**, **Call**.
- Migration **0195** `20261231000195_chat_directory.sql`: `public.chat_directory(p_search, p_team)` (office staff only via `private.chat_user()`), from profiles + HR `employees`. Never: personal email, emergency contact, birth date, leave kind, termination. No couriers / shop users / people who left.
- Photos: signed links (`employee-photos`) after the staff check + a per-person rate limit. Menu: the longest matching entry is highlighted.
- Tests: db `…_chat_directory_test.sql`; e2e `chat-directory` (11); team-chat 28/28, service-portal 36/36. Help: team-chat, service-portal, system-overview.
- **Owner:** paste 0195.

## Monitoring catches up with the new features (0194 — live in Supabase)

- Migration **0194** `20261231000194_monitoring_new_features.sql`: `private.metrics_more()` (ID checks to review, emails not verified / verified today, accounts never activated, self-deletions today / month, open tickets past their SLA target — requests + incidents, not changes — and leave waiting for HR) with alert IDs (User IDs / ticket numbers only); `private.metrics_full()` = snapshot + these + alert details; `monitoring_heartbeat` and `metrics_snapshot_for` use it.
- Website: 8 new `abiye_*` numbers, 4 alerts (ID check waiting 1 day, account never activated 7 days, tickets past their target, leave waiting for HR 2 days), a 5th dashboard page "Accounts, service desk, HR" (Grafana and New Relic). Alert links to `/service` and `/hr` open those portals' own addresses (`alertLink`; Telegram too).
- Tests: db `…_monitoring_new_features_test.sql` (stub `auth.users.invited_at`); e2e monitoring 23/23.
- **Owner:** paste 0194; then download and import again: the Grafana dashboard (Overwrite), the Grafana alert rules, the New Relic dashboard.

## Delete my account — shop, Courier and Business apps (0193 — live in Supabase)

- **Settings → Delete account** in all three apps (`src/components/delete-account/*`, action `src/lib/account/delete-account-actions.ts`): password again + "I understand" + confirm. Staff accounts don't see it (HR closes those).
- Migration **0193** `20261231000193_self_delete_account.sql`: `private.account_delete_blockers` (open orders, wallet money, a delivery on the way, unpaid courier earnings, shop owner, staff), `my_account_delete_check()` (shown before the button), `account_self_delete()` (service role): removes name, phone, birth date, sex, addresses, identity checks + files, profile photo, email record, push / cart / alerts / trusted devices / codes / Fikir chats; orders keep "Deleted customer", phone +251900000000, address "Removed"; couriers / shop users: off duty, off every shop, access removed, "Deleted user". Activity log `account_self_deleted`. New error `account_delete_blocked`.
- The sign-in: erased when there are no orders, payments or earnings; otherwise its email becomes `deleted-<id>@deleted.abiye.invalid`, a random password, blocked. Signed out everywhere first.
- Public page **www.abiye.site/delete-account** (the link Google Play / the App Store ask for): how to delete, what is removed and kept; `?done=1` after deleting.
- Tests: db `…_self_delete_test.sql`; e2e `delete-account` (10).
- **Owner:** paste 0193.

## Verified email for every account + activation emails + email change / magic link templates (0192 — live in Supabase)

- **Every account verifies an email once**, including accounts that already existed (nothing is carried over). Migration **0192** `20261231000192_email_verification.sql`: table `email_verifications` (user, email, when; RLS: own row or customers.view; written only by the service role), `private.email_verified`, `email_verification_status()` (signed-in person), `email_contact_free()` + `email_mark_verified()` (service role). Email accounts must verify their **sign-in email** (a changed sign-in email asks again); phone accounts add a **contact email** (Gmail, not used by another account). Codes have the new purpose `verify`.
- **Gate:** shop, Courier and Business apps show only **Verify your email** (`src/components/email-check/email-check-gate.tsx`, actions `src/lib/account/email-check-actions.ts`) until done, before the terms screen. Before 0192 is in the database the gate is skipped (never locks people out).
- **What counts as verified:** the gate's 6-digit code; any right emailed code (sign-up, reset, sign-in, staff codes — recorded in `checkSmsCode`); any followed email link (`/auth/confirm`: invite, recovery, sign-up, email change, magic link). Staff verify automatically with their emailed sign-in code.
- **Accounts made by staff get an activation email** (no temporary passwords): staff (All employees → Add), couriers / shop users (Users → Add new), approved agents (Service portal), invited customers. `src/lib/account/activation.ts` (`generateLink` invite → our own branded `buildActivationEmail`, link `/auth/confirm?…&app=<courier|business|staff|customer>` → "Activate your account" password page → the app's sign-in). **Send activation email** on staff and courier / shop user pages; **Send invitation again** for customers sends a fresh link.
- **Supabase templates:** new `email_change.html` and `magic_link.html` (same design), in `supabase/config.toml`.
- Tests: db `…_email_verification_test.sql`; e2e `email-verification` (13), `phone-accounts` (adds + verifies a contact email), admin / staff-teams / marketplace / customer-admin read the activation email (`activateAccount` in `tests/e2e/_admin.cjs`); test accounts from `ensureCustomer` are verified unless `emailVerified: false`. Fixed the year-end date in the HR leave db test.
- **Owner:** paste 0192; Supabase → Authentication → Emails → Templates: paste **Change email address** (`email_change.html`) and **Magic link** (`magic_link.html`); Authentication → Sign In / Providers → Email → **Email OTP expiration** = 43200 (links last 12 hours; set by the owner).

## Android apps: app link for PWABuilder packages (no migration)

- `/.well-known/assetlinks.json` (`src/app/.well-known/assetlinks.json/route.ts`, `src/lib/pwa/asset-links.ts`) is served on every address (allowed in `pathAllowed`) and names that address's Android app from Vercel `ANDROID_APP_<COURIER|BUSINESS|CUSTOMER>` + `ANDROID_CERT_<…>` (public values); unset → `[]`.
- Staff-app manifests got a description and a full short name ("Abiye Courier", not "Abiye Courie").
- Owner guide: `docs/ANDROID_APPS.md` (PWABuilder test .apk for the Courier app first; Business and shop later; Google Play later).
## Checkout: type your area to find pick-up points (no migration)

- Pick-up point step: next to "Use my current location" the customer can type their area (e.g. Bole). `searchPickupPlaces` (`src/lib/geo/pickup-search-action.ts`, no sign-in, 20 searches / 10 min per IP, Ethiopia only via the existing Nominatim `searchPlaces`) returns matches; one match is used straight away, several are listed. The chosen place (or the phone's position) sorts every pick-up point nearest first, chooses the nearest and shows "Nearest to … first". Points without a location stay at the bottom.
- e2e: delivery-pricing (12/12) covers too-short text, Enter not placing the order, the result list, nearest first and nothing found.
## Identity check emails in the password-reset design (no migration)

- `customer_identity_approved` / `customer_identity_rejected` emails now use the branded account-email frame (`buildIdentityEmail` in `src/lib/email/branded.ts`): dark green header, eyebrow + title, a Selfie / ID document progress box (Approved / Checking / To send / Not accepted), a red "Reason" box when not accepted, a button straight into the right app (courier/business address from `surfaceUrl`, shop site for customers), a security note and an identity-specific footer. The not-accepted email lists only the refused part (its payload has no status for the other part).
- `brandedHtml` got optional `steps`, `reason` and `footer`; the code emails and Supabase templates are unchanged byte for byte.
## ID document expiry date required (0191 — live in Supabase)

- Courier, Business and shop-site identity check: the document step now requires the **expiry date** (date picker, after today). The form, `submitIdentityDocument` and `submit_identity_document` all check it (the older `submit_identity_check` too, since it calls the same function). The label changed from "Expiry date (if shown)" to "Expiry date", with a new message `needExpiry` (en/am).
- Owner: paste `20261231000191_identity_expiry_required.sql`.
## One password for every portal; portals stay signed in side by side (0190 — live in Supabase)

- HR and Service portals now sign in with the account's normal email + password (then the emailed code and the authenticator), like Admin/OCS. Separate portal passwords and **System → Portal sign-ins** are removed (`portal_passwords`, `hr_passwords`, `portal_login_failures`, `portal_*` RPCs, `portal_access.manage`). Wrong passwords in any portal count towards the normal sign-in lock (Security → Locked accounts).
- Each portal keeps its own session: `portal_mark_session` records 'hr', 'service', 'admin' (operations host) or 'ocs' (staff host). `end_my_other_sessions` ends only older sessions of the same portal, so a person can be signed in to Admin/OCS + HR + Service at once.
- Fixed the real kick-outs: admin **Sign out** and the "no access / wrong address" sign-in refusals used Supabase's default global sign-out, which ended every portal. They now sign out only this browser's session. (Changing your password still signs out everywhere, on purpose.)
- e2e helpers: `hrLogin`/`serviceLogin` use the account password (remembered from `ensureCustomer`/`adminLogin`). Also fixed hr-self-service and service-calendar setup (HR record already created by 0184).
- Owner: paste `20261231000190_one_password_all_portals.sql`. Check Supabase → Authentication → Sessions → "Single session per user" is **off**.
## Commission hidden from shops and couriers; seller hidden until payment (0189 — live in Supabase)

- **Commission**: the Business app (Billing, order cards, Telegram order messages) shows only what the shop receives. Statements show "Your share", without Abiye's commission or the sales total. `partner_me`, `merchant_billing`, `merchant_parts` and `shop_order_message` no longer return commission. With a user key, `order_shop_parts.commission_*`, `partner_shops.commission_pct` and `courier_earnings.commission_etb` cannot be read (column grants). Admin reads a shop's % with `admin_shop_commission()`.
- **Seller hidden**: no "Sold by" on product pages and no `/sellers/<slug>` page (`public_shop` / `public_shops` are dropped). The Business app has no "My shop page" link. At checkout, "Collect it myself from the seller" shows only the city (`collect_shop` returns id/zone/city). The trigger `orders_collect_seller` keeps the seller's name, address, phone and map off a collect order until payment is approved. The order page and the confirmation email show them after that.
- Not changed: the pick-up point list at checkout still names pick-up shops (they are delivery points, not marked as the seller).
- Owner: paste `20261231000189_hide_commission_and_seller.sql` into the Supabase SQL Editor.

## Team chat: message tone and unread numbers (no database change)

- `ChatNotifier` (admin and service portal layouts, office staff) polls `chatNotifyPoll()` (`chat_my_rooms`) every 8 s: plays the built-in `message` tone (`playChatTone`, `src/lib/chat/sound.ts`) when a conversation's unread count goes up, except the conversation open on screen while the window is in front; refreshes the menu numbers when the total changes.
- Menu badges: `/service/chat` and `/admin/chat` = unread team chat messages (`getAdminBadges`). Chat side bar: unread total + **Message sound on/off** (localStorage `abiye-chat-sound`, this browser).
- e2e team-chat: tone on a colleague's message, menu number (service + admin portal), muted = no tone.

## 0188 Terms and privacy accepted at account creation (0188 — live in Supabase)

- Shop sign-up: two separate required boxes, **terms and conditions** and **privacy policy** (server checks both; new error `privacy`, en/am). `record_signup_consent()` (server only) records the privacy policy (`privacy_acceptances`, source `signup`, sha256 of the privacy text) and the current customer terms version, so the first visit does not ask again.
- Must-accept screen (shop site, Courier, Business): also shows the privacy policy with its own box for anyone who never accepted it (`accept_privacy()`, source `app`). Terms already accepted → privacy-only screen. A later change to the privacy text does not ask again (terms keep their versions).
- Admin → Terms & Agreement shows how many accepted the privacy policy (`admin_privacy_accepted()`, Super Admin).
- Couriers and shop users are created by staff; they accept both at their first sign-in (nothing of the app is shown before).
- Order: deploy, then paste `20261231000188_privacy_consent.sql` (before it, the privacy part is skipped quietly).

## 0187 Security fixes from the review (0187 — live in Supabase)

- Wrong-password locks are temporary: 3 wrong passwords lock for 15 minutes, the next lock 1 hour, then 24 hours (steps forgotten after a right password or 24 h without a lock). Password-reset link / staff Unlock still open at once. Staff locks from All employees stay until unlocked (`locked_until` null).
- One network counts toward locks for at most 10 wrong passwords an hour (`login-fail:net:<ip>` rate limit in `recordLoginFailure`), so nobody can lock many accounts.
- Security → Locked accounts lists running locks only, with **Opens again**. The Telegram 🔒 alert says for how long. New lock message (en/am).
- Ad and banner links: `//other-site` refused (DB checks + admin forms). Site images storage: no SVG.
- `unzipper` forced to 0.12.5 (npm audit: 0 vulnerabilities); `exceljs` is a `serverExternalPackages` entry (its optional S3 import broke the bundle).
- Not changed: HR/Service portal passwords keep their own lock (ticket to the technical team), as designed in 0180.
- Owner: paste `20261231000187_security_hardening.sql` (after 0186). The code works before and after it.

## App menu: header no longer cut off; full profile picture

- `AppDrawer` (Courier + Business apps): the header and footer no longer shrink when the menu is long (the Business menu cut off the photo / Verify circle and name). Tapping the profile picture opens it full screen (`app-photo-open` → `app-photo-full`, Close returns to the menu). Shop users already verify their identity like couriers (Verify circle → /business/verification when Identity checks are on).

## Courier / Business apps: email or phone number + password, no code (no database change)

- Couriers and shop users sign in with **email or phone number + password** and go straight in: no emailed / SMS code on a new phone, no authenticator. A phone number is looked up server-side (`code_account_for`, courier / shop accounts only, after validation + rate limit); errors never show the account's email.
- `/admin/mfa` lets an app session that lands there straight in; `startAppSecondStep`, `AppCodeForm` and `app-code-actions` removed. Forgot password (6-digit code) unchanged.
- Fingerprint / face setup kept for later (Settings switch, keys, `BiometricVerify`); sign-in does not ask for it. `biometric.smoke.cjs` is parked (`BIOMETRIC_E2E=1` to run).
- Admin app-user page: "Sign-in: email or phone number + password"; **Forget their phones** now only removes fingerprint keys. Help: couriers, shop-users, permissions-model, system-overview.
- e2e app-codes 23/23, app-users 17/17, courier 112/112, mfa 21/21, admin pass.

## 0186: staff sign-in code by work email (0186 — live in Supabase)

- Admin, HR and Service portals: work email + password → a **6-digit code emailed to the work email** (10 minutes, new code after 1 minute, 5 tries) → the authenticator code (or its set-up). Same `/admin/mfa` page: the email step shows first (`StaffCodeForm`, `src/lib/auth/staff-code*.ts`).
- Database (`20261231000186_staff_email_code.sql`): `sms_codes` purpose `staff` (email only; 10 per address per 10 min, 40/day, no per-network limit); `private.staff_code_sessions` + `staff_code_verify()` (service role); `private.mfa_verified()` now needs aal2 **and** the emailed code for office staff (couriers / shop users / customers unchanged); `my_staff_status()` returns `email_code`.
- The code is tolerant of a database without 0186 (no `email_code` → step skipped), so deploy first, then paste the SQL.
- The customer code page refuses staff codes (a staff code could otherwise open a session without the password).
- Tests: db `…_staff_email_code_test.sql` (20 checks; `_helpers.sql` marks test sessions as email-verified); e2e mfa 21/21 (new email-step checks), team-chat, service-portal, hr-portal, app-users, staff-teams, courier, admin-help all pass. `passMfa` handles the email step.

## Team chat moved into the service portal (no database change)

- Abiye Chat now lives at `/service/chat` inside the service portal frame (its menu, sign-in and idle sign-out); **Team chat** is the second menu item. Old `/admin/chat` links (and the admin menu item) forward there via `src/proxy.ts`. The HR portal top-bar chat button is gone.
- Every office staff member can sign in to the service portal for the chat: without ticket permissions the menu shows only **Team chat** and `/service` sends them to it (they still need a service portal password from Portal sign-ins).
- `requireChat()` now requires a service portal session. Help: team-chat (new screenshots), service-portal, hr-portal, system-overview. e2e team-chat 22/22, service-portal 36/36, hr-portal 30/30, admin-help 19/19, support-sessions 36/36.

## HR portal: emergency contact in the details, no separate HR details form (0185 — live in Supabase)

- The HR portal employee page no longer shows the **HR details** form (Fayda / passport, address, end date…); **Documents** stay. The **emergency contact** (name + phone) is now part of **Edit details** and shown on the profile (`employees.emergency_name` / `emergency_phone`, saved by `hr_set_emergency` right after `hr_save_employee`). Copied once from the old HR details.
- Couriers and shop users keep their HR tab in the admin portal (App users) unchanged.
- Tests: db `99…_emergency_contact_test.sql`; e2e staff-teams 25/25, hr-identity 22/22, hr-portal 30/30, app-users 17/17.
- 0185 run in Supabase by the owner (check returned true).

## Work email sign-in, All employees, HR owns the rest (0184 — live in Supabase)

- **Employees sign in with their work email.** The sign-in email of a staff account is the work email of its HR record: a trigger on `auth.users` keeps `employees.work_email` equal to it; HR cannot change the work email of a linked employee (read only in the HR form).
- **Super Admin changes sign-in emails** (admin → All employees → person → *Change sign-in email*, or *Make it the sign-in email* where an older HR work email differs). Password unchanged; Activity log `staff_email_changed`. New error code `email_taken`.
- **New accounts** may use any domain (e.g. @abiye.site) via a one-time pass (`admin_staff_email_pass`, staff.manage); customers stay Gmail-only. A new account with the work email of an unlinked HR record is linked to it at once; otherwise an HR record is started (`auto_started`) and replaced when HR links the account to the right record. One-time: every staff account without an HR record got one.
- **Staff → "All employees"** (`/admin/staff`): one searchable table with only Access (deactivate / reactivate), Sign-in lock (**Lock / Unlock**, new), Password reset, Two-step login reset; plus Add account and Deleted. Departments, managers, names, personal details, HR details & documents and **Delete** are no longer there. `/admin/staff/[id]` is the account page; `?view=hr` (from Admin → HR and Documents) opens the person's HR portal page.
- **HR portal** got: **Departments** (`/hr/departments`, add / rename / remove; `admin_save_team` / `admin_delete_team` now accept hr.manage), **Personal details** (date of birth, sex) and **HR details + Documents** on the employee page. HR name and department are pushed to the account.
- Tests: db `99…_work_email_test.sql` (29 checks); e2e `staff-teams` rewritten (23/23); admin, hr-identity, hr-portal, mfa, member-id, search-permissions, users-section, customer-admin, courier, app-users, admin-help pass.
- 0184 run in Supabase by the owner (check returned true).

## Abiye Chat: team chat with channels, groups and direct messages (0183 — live in Supabase)

- **Team chat** in the admin menu (and under *Other portals* in the service portal, a button in the HR portal top bar) opens **Abiye Chat** at `/admin/chat` on the admin address with the admin sign-in (no new address or password). Its own full-screen layout: side bar with Channels / Groups / Direct messages and red unread counts, messages refresh every 3 s, Enter sends, edit / remove your own messages.
- **Who**: every active office staff member (not couriers, shop users, customers). **Channels** (public — browse and join — or private), **groups** (always private), **direct messages** (one per pair; nobody else ever reads them, admins included).
- **Team leads create** channels and groups: new permission **chat.create** (Manager + Super Admin by default; give it per person or permission set). The creator owns the room: name, topic, members, archive.
- **Admin**: new permission **chat.manage** (Super Admin): **Manage chat** lists every channel and group (members, messages, last activity), opens any of them, changes members / names, removes messages, archives / restores. Direct chats are only counted. Room changes are in the Activity log.
- **Text only** — no uploads anywhere; pasting or dropping files is refused; 4000 characters per message; 40 messages a minute per person.
- DB 0183: `chat_rooms`, `chat_members`, `chat_messages` (RLS on, no table grants — all through `chat_*` security-definer functions); new error codes `chat_archived`, `chat_name_taken`.
- Owner: paste **0183** in the Supabase SQL Editor (after 0182).

## Ticket queues: no automatic assignment, one menu entry per queue, notes apart from the chat (0182 — live in Supabase)

- **No automatic assignment** (0182): new, moved and unassigned tickets stay in their queue until a member presses **Take** (in the queue list) or **Take this ticket** (on the ticket). The auto-assign triggers are dropped; `private.auto_assign_ticket` / `assign_waiting_tickets` do nothing. Paid **orders** are still given out automatically (unchanged).
- **Every queue visible, only members change**: `private.ticket_readable` lets anyone with support.view / support.manage / any queue.* permission read all five queues (HR and Finance included). `private.ticket_writable` now needs the queue's permission **and** membership (`private.queue_member`: member of `ticket_queue_members` or active Super Admin). So after an escalation the old queue still reads the ticket but cannot answer, move or resolve it. **Assigned to** only offers members of the ticket's queue; assigning someone else fails with `invalid_assignee`.
- **Service portal menu**: a "Ticket queues" group with **L1**, **L2**, **L3**, **HR**, **Finance** (each `/service/queues/<l1|l2|l3|hr|finance>`, red count of open tickets), plus Queue members and Priority rules. The banner on each queue says "member" or "Read only". `/service/queues?level=…` redirects (old links, Telegram).
- **Internal notes are notes**: on a ticket, the chat shows only the conversation with the requester (no internal switch); **Internal notes** is a separate list under it (author, time, newest first, **Add note**). Automatic and visitor tickets show notes only.
- Owner: paste **0182** in the Supabase SQL Editor. Then add the right people to each queue in Service portal → Queue members (people who are not members can only read).

## Customers stay signed in for 30 days

- Customer website / app inactivity sign-out changed from 20 minutes to **30 days** (`IDLE_MINUTES.customer` in `src/lib/security/idle.ts`). Admin (3 h) and Courier / Business apps (48 h) unchanged. Activity cookies now live 60 days (`ACTIVE_COOKIE_DAYS`) so a visit after 30 days still signs out. Message: "signed out after 30 days without use". One device per account still applies. No database change; e2e idle-signout updated.
- Owner: Supabase → Authentication → Sessions — keep "Time-box user sessions" and "Inactivity timeout" off (or at least 30 days), or Supabase signs customers out earlier.

## Visitors: new sign-in and create account design

- `/account/login`, `/account/signup`, `/account/forgot-password`, reset and code pages share a new layout (`src/components/account/auth-card.tsx`): on laptops a green brand panel (welcome text, three benefits) beside the form; on phones a slim brand strip. A **Sign in / Create account** switch at the top (keeps `?next=`; Create account greyed out when sign-ups are off).
- Fields with icons (email/phone icon follows what is typed), taller rounded inputs, **show / hide password**, a **strength bar** on new passwords, sign-up method cards (Email / Phone number), **Birthday and sex** folded away as optional, "Send code" + "Back to sign in" on Forgot password.
- No database change. New texts in both languages. e2e account checks the switch, strength bar, show password and the folded optional fields.

## App sign-ins by code, branded emails, push-only order updates (0181 — live in Supabase)

- **Codes by email or SMS** (0181 `code_issue`): customers sign up with email and confirm it with a 6-digit code (no link); **Forgot password** for customers, couriers and shop users takes an email **or phone number** and sends a code (SMS once an SMS company is live, otherwise to the account's email), then a new password; every device is signed out (`app_reset_done`). Limits: 3 per address per 10 min, 10 per network per hour; daily SMS cap counts SMS only.
- **Couriers and shop users: no authenticator app.** Password, then a 6-digit code on a new phone (remembered 30 days) or the fingerprint. The DB records the verified session (`private.app_verified_sessions`; `private.mfa_verified` accepts it for courier/partner roles only). Existing courier/partner TOTP factors are deleted. Office staff still use the authenticator. Admin app-user page: **Forget their phones**. Fingerprint works on one phone at a time (turning it on after a code moves it).
- **Emails**: new branded look (`src/lib/email/branded.ts`) for code emails and the three Supabase Auth templates (`supabase/templates/confirm|invite|recovery.html`, generated by `scripts/email-templates.mjs`).
- **No order / payment / delivery / top-up emails** to customers: these already go by push only (0089 email filter); verified again in tests.
- SMS provider still not chosen: everything works by email now; switching SMS to Live in SMS verification routes codes by SMS.
- Owner: paste 0179, 0180, 0181 in the Supabase SQL Editor; paste the three templates into Supabase → Authentication → Email Templates; check RESEND_API_KEY / EMAIL_FROM in Vercel.

## Portals: full width, calendar, portal sign-ins managed by Super Admin / Engineering (0179, 0180 — live in Supabase)

- **HR portal full width**; no **Help** button in the HR and service portals (the help stays in the admin portal); Incidents / Requests / Changes lists lost their "New" button (Create new in the menu stays).
- **Calendar (0179)**: `calendar_events` (+ `calendar_event_save` / `calendar_event_delete`, owner or Super Admin) and `calendar_items(from, to)` = events + planned changes (`service_changes`) + approved leave (name and days only). Every office employee (`private.is_office_staff()`, not couriers / shop users) sees everything. Pages `/service/calendar` and `/hr/me/calendar` share `src/components/calendar/calendar-view.tsx`; actions in `src/lib/calendar/actions.ts`. e2e `service-calendar`.
- **Portal sign-ins (0180)**: `private.portal_passwords` (hr | service; the old HR passwords were copied) + `private.portal_login_failures`. Nobody sets their own: **Admin → System → Portal sign-ins** (`/admin/portal-access`, permission `portal_access.manage`, given to super_admin and engineering) creates / resets (random password shown once), unlocks and removes. `portal_password_check` locks after **3 wrong passwords in 10 minutes**, opens an Engineering `account` request in the person's name (number shown on the sign-in page) and ends that portal's sessions. The service portal now has its own password and session too (`portalSignIn` in `src/lib/auth/actions.ts`; `portal_mark_session`), the admin layout sends service sessions to `/service`. My account lost the HR password panel; `set_hr_password` and friends were dropped.
- Old `/admin/support|internal-tickets|queues|service` links forward in `src/proxy.ts` before any sign-in.
- e2e: `portal-access` (replaces `hr-password`); every e2e that opens `/service` signs in with `serviceLogin` (`tests/e2e/_admin.cjs`). The help screenshot script signs in to each portal separately.
- **Owner:** paste 0179 then 0180; then on **Portal sign-ins** create Service portal passwords for the staff who use tickets (they cannot sign in to the service portal until then). HR passwords set earlier still work.
## HR self-service (0178 — live in Supabase)

- **Every employee** (employee record linked to their sign-in) can now use the HR portal with their own HR password (My account → HR portal password). They see a "Me" menu: **Home** (company news, "I have read this"), **My learning**, **Leave**, **My details** (record + own documents). HR (hr.manage) also keeps the HR menu.
- **Courses**: HR builds a course (https training link, pass mark, questions with answers and the right one) and assigns it with a due date. The employee presses **Start training** (opens the link; recorded), answers the questions, ticks the confirmation and submits. `my_course_complete` marks it on the server (answers never reach the browser; max 10 attempts).
- **Leave**: holiday / day off / sick / unpaid / other, working days only, half day, overlap check. The request goes to the manager (`profiles.manager_id`), then HR; with no manager it goes straight to HR. A reason is needed to refuse. Allowance per employee (`employees.annual_leave_days`, default 20); used / left shown. Cancel while waiting or before an approved leave starts.
- **News**: HR posts (pin, link, scheduled publish, "must confirm read"), with a read count.
- Documents download via `/hr/me/documents/<id>`: `my_document_path` confirms ownership, then a 2-minute signed link.
- Tests: db test `99zzz…_hr_self_service_test.sql`; e2e `hr-self-service.smoke.cjs` 21/21; hr-portal, hr-password, hr-identity, timesheets, account and staff-teams e2e all pass; `npm run check` 276/276.
- 0178 was run in the Supabase SQL Editor (check returned true).

## Service portal: INC / REQ / CHG (0177 — live in Supabase)
- Own address `SERVICE_HOST` (service.abiye.site; until set, /service on the staff and Super Admin addresses). Same admin password; its sessions are their own kind (`private.portal_sessions`), so one-device-per-account does not kick the admin session. Shared frame `src/components/staff/staff-shell.tsx` (admin layout uses it too); menu `SERVICE_ROUTES`.
- Ticket pages moved: `/admin/support` → `/service/customer`, `/admin/internal-tickets` → `/service/internal`, `/admin/queues` → `/service/queues`; the old addresses forward (`[[...rest]]` redirect pages). Admin menu: one **Service portal** entry (`/admin/service`) with the combined badge. On the service address, `/admin/*` links go through `/service/open-admin` to the person's admin address.
- Numbers: `INC-` (incidents, staff only), `REQ-` (requests: staff + every customer / courier / shop ticket), `CHG-` (changes, staff only), 6 digits from sequences starting at 1001; old `IT-…` / `T-…` kept in `legacy_number` (searchable).
- New pages: dashboard (my work, counters, overdue, approvals), Incidents / Requests / Changes lists (`service_list`), Create new (`service_create`, required fields per type, priority = impact × urgency, SLA P1 4 h / P2 8 h / P3 3 d / P4 5 d), Change approvals, lookup `/service/r?q=` and `/service/r/<number>`.
- Records: requester card (`service_requester`), classification (`service_update`), mandatory resolution code + notes ≥ 10 (`service_resolve`; customer tickets get the notes as the reply), change phases Assess → Authorize → Scheduled → Implement → Review → Closed (`service_change_move`, approver needs `changes.approve`, never the requester), Raise incident from a customer ticket (`service_raise_incident`, linked both ways).
- Owner: run 0177 in the SQL Editor; in Vercel add `SERVICE_HOST=service.abiye.site` and the domain service.abiye.site to the project (DNS like hr.abiye.site).
- Next: HR self-service (0178): company news, learning courses (URL + quiz + confirm), leave requests (manager → HR), my details / documents.
## HR portal: own password, own sessions (0176 — live in Supabase)
- Same email, separate **HR password** (`private.hr_passwords`, bcrypt), set in admin My account → HR portal password (confirmed with the admin password, must differ from it; `set_hr_password`). Super Admin sees / removes them on System → HR portal (`admin_hr_password_list`, `admin_clear_hr_password`).
- HR sign-in (`hrSignIn`, login page in HR mode on hr.abiye.site or `?next=/hr`): `hr_password_check` (server only, rate limited) → server opens a session with a never-sent sign-in link (`generateLink` + `verifyOtp`) → `hr_mark_session` records it in `private.hr_sessions` → authenticator code as usual.
- An HR session has only `hr.manage` (`has_permission`, `can_view`, `my_admin_context`) and no role (`current_role_key`); `/admin` sends it to `/hr`, `/hr` asks an admin session for the HR password. Profiles readable with hr.manage (`profiles_hr_read`).
- One device per account is per kind: `end_my_other_sessions()` (replaces Supabase sign-out "others"; falls back to it before 0176) ends other HR sessions after an HR sign-in and other non-HR sessions after any other sign-in.
- Tests: db `..._hr_password_test.sql`; e2e `hr-password.smoke.cjs` (15); `hr-portal` / `timesheets` sign in to HR with `hrLogin` (`_admin.cjs`).

## Timesheets + My team (supervisors) (0175 — live in Supabase)
- Migration `20261231000175_timesheets_team.sql`: `timesheets` (one per person per Monday week; draft / submitted / approved / returned; minutes kept at submit) and `timesheet_adjustments` (+/− minutes per day with a reason). Week minutes come from `staff_work_log` (`private.ts_days`): worked = On duty + Meeting; Break / Lunch shown separately.
- RPCs: `timesheet_week`, `timesheet_adjust`, `timesheet_remove_adjustment`, `timesheet_submit` (own), `timesheet_decide` (supervisor; send back needs a note), `timesheet_list` (team / all = hr.manage), `team_board`, `team_set_status`, `team_performance` (≤ 92 days).
- Supervisor = role `manager` (Manager permission set) for profiles whose `manager_id` is them; Super Admin for everyone (`private.is_supervisor_of`). Supervisors may read their agents' `staff_work_log`.
- HR manager (`employees.manager_id`) and Staff page manager (`profiles.manager_id`) are kept the same by triggers.
- Pages: `/admin/account/timesheet` (everyone; also in the duty menu and My account), `/admin/team` (Team board / Timesheets / Performance) + `/admin/team/timesheet/[profile]`, HR `/hr/timesheets` (+ `/[profile]`, read only).
- Tests: db `..._timesheets_team_test.sql`, e2e `timesheets.smoke.cjs` (21). Help: new `my-team`, updated my-account, duty, permissions-model, system-overview.

## HR portal (hr.abiye.site) — employees, onboarding / offboarding tickets, leave (0174 — applied in production)
- New migration `20261231000174_hr_portal.sql`: `employees` (staff only; photo, title, level L1–L8, department = staff team, manager, type permanent/temporary/contract/intern, start/end, working hours, location, LinkedIn, about, status onboarding/active/on_leave/terminated), `employee_events` (history), `hr_ticket_templates` (onboarding / offboarding / leave / return; Super Admin edits; `{placeholders}`), private bucket `employee-photos`. Existing staff were copied in once.
- RPCs (hr.manage): `hr_save_employee`, `hr_link_account`, `hr_change_status` (leave / return / terminate / cancel_termination), `hr_set_photo`; Super Admin: `admin_save_hr_ticket_template`. Each step writes an Engineering internal ticket (categories `onboarding` / `offboarding`) from the template.
- Access: `private.hr_sync` switches `profiles.is_active` off (and ends sessions) from the leave start / last day, and back on when a leave ends; pg_cron `abiye-hr-sync` runs it hourly. A Super Admin's own access is never switched off by HR.
- Address: new surface `hr` (`HR_HOST`, optional). With it set, hr.abiye.site opens only `/hr` + sign-in; without it, `/hr` opens on the staff / Super Admin addresses. Pages: `/hr` (people cards, stats, tabs, search + filters), `/hr/employees/new`, `/hr/employees/[id]`, `/hr/org` (org chart). Admin: `/admin/hr-portal` (Super Admin: address, who has hr.manage, templates).
- Owner steps: run 0174 in the Supabase SQL Editor; in Vercel add the domain hr.abiye.site and the variable `HR_HOST=hr.abiye.site`; give the HR team's permission set the HR permission.
- Tests: db `..._hr_portal_test.sql`, unit `hosts.test.ts` (HR address), e2e `hr-portal.smoke.cjs` (29).

## Terms & agreements: Save draft / Edit / Publish (0173 — applied in production)

- Migration `20261231000173_terms_drafts.sql`: `app_terms_drafts` (one draft per app; RLS on, no grants — only `admin_save_terms_draft`, `admin_discard_terms_draft`, `admin_terms_draft`, Super Admin only, audited); inserting a new `app_terms` version clears the draft (trigger). DB test `…_terms_drafts_test.sql`.
- `termsEditor` action (`intent` = draft / publish / discard; from the read-only view Publish draft publishes the saved draft). Admin → Terms: form shows the draft (else the published text), read-only until **Edit**; buttons **Save draft**, **Publish**, **Cancel**; read-only: **Edit**, **Publish draft**, **Discard draft**; status note says whether a draft is saved.
- `ActionForm`: `intent` + `buttons` (extra submit buttons with their own intent / confirm; `locked: true` ones show next to Edit). Fixed: the Edit row and the editing row have separate keys (React reused the Edit button as the submit button, so one click unlocked and sent the form).
- Admin text boxes keep their rows (`textarea.admin-field { height: auto }` — the field style's h-10 squeezed them to one line).
- Phones: the shift timer pill in the admin top bar is hidden below `sm` (the top bar was 24 px too wide while on duty with open tickets; the On duty button still shows the status).
- Terms actions read the form as typed (`rawForm`): an empty Amharic text stays empty (the shared `formObject` copied the English text into it).
- **Production:** `20261231000173_terms_drafts.sql` applied (check returned true).

## Admin: card lists scroll in a fixed window

- `Searchable scroll`: on laptops the card list fills the rest of the screen in a framed window (`admin-fill-wrap`, `[data-testid=list-window]`) and scrolls by itself; title, search and filters stay. Used on Account approvals, Applications, Product approvals, Reviews. Phones and print unchanged. No database change.

## Admin: visible "Choose file" button on every file field

- `globals.css`: `.admin-main input[type=file]` (not `sr-only`) is a block with a dashed frame and a green **Choose file** button (`::file-selector-button`); `Field` labels with `htmlFor` are `block`, so the field sits under its label (Ads, News, Careers, Banners, Documents, App sounds). No database change.

## Admin: search + filters on every list (search matches the start of words)

- `src/components/admin/searchable.tsx` (`Searchable`, used by every `Table scroll` and by card lists marked `data-row`) now: matches words that START with the typed text (row text split on spaces and on punctuation, so `aby`, `aby-2026` and `0007` all find ABY-2026-0007); builds dropdowns from table columns named Status / Type / Category / Shop / City / Bank / Payment / App / Action / Priority / Team … (badge cells give one value per badge), from `[data-facet]` tags in card rows, or — for card rows without tags — from their badges ("Status"); adds **From / To** (DateInput, dd.mm.yyyy) when rows show a date (`data-date` or the first dd.mm.yyyy in the row); **Clear**; "x of y shown"; re-reads rows after server re-renders (MutationObserver). Search box shows even when the list is empty.
- `Table` props: `dates={false}` where the page already filters by date on the server (activity, analytics, notifications, performance, security, support, users, reports), `filters={false}` (Shops: server filters), `searchBox={false}` where the page has its own server search (Users lists, Identity checks, KB articles, earnings, work hours). `Panel row` makes a panel one searchable row.
- Newly searchable/filterable: Account approvals (Signed up with, Check, sign-up date), Applications, Product approvals (Shop), Ads, News, Careers, Reviews (Stars), Order feedback, Expiring documents (What, expiry date), Payouts due, Promotions, Identity checks, KB articles / synonyms / intents / categories / chats, courier / shop / user payment histories.
- Test: `tests/e2e/list-tools.smoke.cjs`. No database change.

## Admin: fixed title and filters, list scrolls on its own; cart "Continue shopping" → Home

- Laptop (lg+): the admin shell is one screen high — top bar and side menu stay, the page scrolls inside `[data-testid=admin-scroll]`, and a `Table scroll` that sits directly in the page (or in its `Searchable`) fills the rest of the screen and scrolls by itself (`.admin-main` / `.admin-fill` rules in `globals.css`), so the title, filters and column names stay in view. Tables with a set `height`, or inside panels/tabs, keep their 65vh box. `SubTabs` stick to the top of the scroll area (`lg:top-0`). Phones unchanged; printing unchanged.
- Admin uses the full screen width (no 1280 px cap; `main.admin-main` with `lg:px-8`). Sales reports: title, date pickers and Print stick to the top; every list (By bank account, By day, Payments verified by, Top products, Cancelled after payment) is a fixed-height `Table scroll` with **Search this list…** from one row (`Table searchFrom`); printing drops the heights (`print:h-auto`) and hides the search boxes. By day shows dd.mm.yyyy.
- Admin → Shops: GET filters (name / address / staff, city, open / closed, type: sellers / pick-up / no pick-up / no staff, has money to pay; "x of y"). Every `Table scroll` now shows **Search this list…** from one row (`searchFrom` default 1, was 6).
- Empty cart / empty checkout: **Continue shopping** goes to the main Home page (`/`), not `/shop`.
- No database change.

## Biometric login (fingerprint / face) — Courier and Business apps

- Settings → **Biometric login** switch (courier `/courier/settings`, Business `/business/settings`; `src/components/app-ui/biometric-login.tsx`). On: the phone's own lock (fingerprint, face or phone PIN) is saved as a Supabase **WebAuthn MFA factor** (`supabase.auth.mfa.webauthn.register`, platform authenticator, user verification required). The phone remembers which key is its own (localStorage `abiye-bio:<userId>`); "Also on N other phones" → Remove (lost / old phone). Off deletes this phone's key.
- Sign-in: password as before, then on that phone `/admin/mfa` shows **Sign in with fingerprint** (asked straight away except on iPhone, where it needs a tap) instead of the 6-digit code; **Use the 6-digit code instead** always works. Supabase makes the session aal2, so the database rules are unchanged; `finishBiometricSignIn` then logs the sign-in (`admin_login_success`, `method: biometric`) and ends other sessions like the code. Refused fingerprints count as `admin_mfa_failed`. Only the `courier` and `partner` permission sets are offered it (`BIOMETRIC_ROLES`); office staff and Super Admin keep the code only. Staff → Reset two-step login also removes the keys.
- Code: `src/lib/auth/biometric-actions.ts`, `src/lib/auth/biometric-device.ts`, `src/app/admin/mfa/biometric-verify.tsx`, `getMfaState().biometricIds`. Local `supabase/config.toml`: `[auth.mfa.web_authn]` on + `[auth.webauthn]` relying party (without it the auth server answers 500). Test `tests/e2e/biometric.smoke.cjs` (18/18, Chrome virtual fingerprint reader). No database change.
- **Production status:** the Passkeys page has the relying party (ID `abiye.site`, origins courier + business). WebAuthn MFA itself has no dashboard switch, and turning on gave `mfa_webauthn_enroll_not_enabled`; the owner chose to leave it for now (it needs the Supabase Management API: `mfa_web_authn_enroll_enabled` / `mfa_web_authn_verify_enabled`, or Supabase support). The switch is hidden until Vercel `BIOMETRIC_LOGIN=on` (`src/lib/env.ts`), so couriers see no error; set it only after Supabase has it on. Local test server runs with `BIOMETRIC_LOGIN=on`.

## Information pages redesign (About, Knowledge base, Privacy, Terms)

- Shared `InfoHero` (`src/components/shop/info-hero.tsx`): green banner with soft moving light, gold eyebrow, title, intro, icon — same look as Careers.
- **About**: banner (business name, About title, tagline), the About text as a lead card + headed sections as cards, "What we offer" department tiles, "Why shop with us" tick cards, closing green band with Shop now / Contact us / "We are hiring" (only when jobs are open).
- **Knowledge base** (`KbHome`, also the courier / Business help centers): banner with the search box inside, topics as cards with an icon per topic (by English name), article count and arrow rows; search results in a card; install-the-app and "Still need help?" cards. Titles/summaries now fill `{name}` etc. (was shown raw in the list). **Article pages** (`KbArticleView`): banner (topic, title, summary, All articles), body in a card, numbered steps, related articles as cards.
- **Privacy / Terms** (`LegalShell`, `LegalSections`): banner with a Privacy | Terms switch (Terms shows the published version number), solid draft notice, "On this page" (sticky on laptops) and numbered sections in one card. Published Terms keep the English / Amharic switch (`TermsBilingual` `toc` prop); the apps' terms screens are unchanged.
- Follow-up: About, Knowledge base and article pages start their content below the banner (no overlap); Privacy/Terms keep the overlapping draft notice + cards.
- No database change.

## Contact page: icons with pop-up cards (like the footer)

- `/contact` now shows the contact ways as big icon tiles with a label (Phone, Email, WhatsApp, Telegram, Address, Opening hours, then Instagram / TikTok / Facebook). Tapping one opens the same card as the footer (value + Call / Send email / Open WhatsApp / Open Telegram / Open map, and Copy); social networks open straight away. The card now sits right under the tapped icon (footer too). Shared list: `src/components/shop/contact-items.tsx`; `FooterContact` got `variant="tiles"`. account/admin e2e updated. No database change.

## ✅ 0172 applied (check returned true) — Careers: Admin → Careers, Careers page, new footer

- New **Admin → Careers** (permission `careers.manage`, Super Admin has it; menu group Products). Tabs: **Job openings** (Open / Scheduled / Closed / Draft, Publish/Hide, Delete, View, Edit), **Post a job** (title, department, location, job type, description with paragraphs and "-" lists, About us — prefilled from the latest job —, apply by email or https link (empty = shop contact email), closing day, publish time, Published), **Careers page** (heading, intro, background picture or looping video + optional still picture; files go straight to the public `site-careers` bucket and are checked server-side; replaced files are deleted).
- Visitors: **Careers** in the top bar (now 5 items, fits 360 px in en/am), drawer, footer and sitemap. `/careers`: full-width hero (muted looping video, picture, or a moving green design), job search (words in title/department/location/type/description) + Department / Location / Job type filters, result count, empty states. `/careers/<address>`: hero with title and chips, About the role, About us, sticky Job details card, **Apply now** (mailto with the job title as subject, or the link in a new tab), JobPosting structured data. RLS hides drafts, future and closed jobs (404).
- **Footer redesigned**: logo + tagline (Settings tagline, else a default), "Reach us" round icons only — phone, email, WhatsApp, Telegram, address, opening hours open a small card with the value and Call / Send email / Open WhatsApp / Open Telegram / Open map (+ Copy); Instagram / TikTok / Facebook open straight away. Columns Explore (News, Careers, Contact) and Information (About, Knowledge base, Privacy, Terms). Still hidden for signed-in customers and in the installed app.
- Tests: db `99zzz…_careers_test.sql`, unit `tests/unit/careers.test.ts`, e2e `tests/e2e/careers.smoke.cjs` (29/29); landing e2e expects 5 links. Help: new `careers.md` (+3 screenshots); settings, permissions-model and system-overview updated.
- Applied in production by the owner (check returned true). No Vercel change.

## Visitor menu redesign (Home / News / About us / Contact)

- The signed-out top menu is now a segmented control: soft rounded track, an icon per link, the current page as a raised white pill in brand green. Phones: full-width row in four equal parts (icon above label, no sideways scroll; checked at 360 px in English and Amharic). Laptops: icon beside label in one pill. `VisitorNav` in `src/components/shop/header-client.tsx`. No database change.

## ✅ 0171 applied (check returned true) — News for website visitors, Admin → News

- New **Admin → News** (permission `news.manage`, Super Admin has it; menu group Products): write posts with title, short summary and full text (each optionally in Amharic; English shown when the Amharic is empty), a cover picture (required), up to 12 photos, a video file (MP4/WebM ≤ 50 MB) and/or a YouTube link, publish time (later = scheduled), Published (draft when off) and Pin to top. List shows Published / Scheduled / Draft, with Publish/Hide, Pin/Unpin, Delete (removes the files) and Edit (remove single photos, replace cover/video).
- Files go from the browser straight to the public `site-news` bucket (`news/<uuid>.<ext>`, writable only with news.manage); the server checks each new file's real content and size, deletes refused uploads and files a post no longer uses.
- Visitors: **Latest news** strip on the home page (signed-out only, pinned first, then newest), **News** in the visitor top bar, drawer and footer, `/news` (all posts) and `/news/<address>` (full page: cover, text paragraphs, video player, privacy-enhanced YouTube player, photos, more news; Open Graph for sharing). Drafts and future posts are hidden by RLS (404). Sitemap includes the posts.
- Security: RLS (anon/authenticated read only published + time reached; writes only `has_permission('news.manage')`), DB checks on paths, address and YouTube link; CSP `frame-src` now allows only `https://www.youtube-nocookie.com`.
- Tests: db test `99zzz…_news_test.sql`, unit `tests/unit/news.test.ts`, e2e `tests/e2e/news.smoke.cjs` (19/19); landing e2e now expects 4 visitor links. Help: new article `news.md` (+ screenshots), system-overview and permissions-model mention News.
- Applied in production by the owner (check returned true). No Vercel change.

## New app icon from the Abiye logo (no SQL)

- No SQL and no Vercel change.
- The built-in icons in `public/icons` are new: the logo's bold slanted green "A", with the two gold swooshes, on warm white (the owner chose the white version over the green one). Files: icon-192, icon-512, apple-touch-icon (full-bleed for iPhone), maskable-512 (inside Android's safe zone), favicon-32 and icon.svg. The green-background version was offered too and not chosen. This replaces the old icon, an "A" over a gold smile that looked too close to another well-known brand.
- `/app-icon/[variant]` now uses the uploaded App icon (Admin → Settings), otherwise the built-in icon. It no longer draws the wide header logo on a white square. The 32 px tab icon uses favicon-32.
- Tests: e2e pwa 19/19 (updated for the new fallback), check 267. Help: settings.

## ✅ 0170 applied (check returned true) — Fewer disk writes (Supabase "Disk IO budget" warning)

- Applied in production by the owner (check returned true). No Vercel change.
- Production statistics (pg_stat_statements / pg_stat_all_tables): almost no disk reads, so the budget goes on small, constant writes. The top ones were `rate_limits` (37.7k row writes), `private.monitoring` (17k), pg_net's heartbeat queue, `cron.job_run_details` (a row a minute), and auth sign-ins.
- 0170 changes:
  - `rate_limits` becomes an unlogged table (no WAL; after a crash the counters restart at zero).
  - The heartbeat still runs the order / delivery timers every minute, but writes `last_heartbeat_at` at most every 2 minutes.
  - `metrics_read_at` is written at most every 5 minutes.
  - `monitoring_report` writes the push result and alerts only when they change (or every 5 minutes).
  - A daily pg_cron job `abiye-cron-cleanup` keeps 2 days of `cron.job_run_details`. It is skipped where pg_cron is missing, as in the test databases.
- Not changed: courier / Business refresh every 20 s (needed for new-order ringing) and the 15 s sign-in check, which only reads.
- Tests: db `99zzz…_disk_writes_test.sql`; e2e monitoring 22/22; check 267.

## ✅ 0169 applied (check returned true) — Re-apply 0165 (closed tickets hidden in the courier / Business apps)

- Applied in production by the owner (check returned true). No Vercel change.
- Production check showed `partner_tickets()` without the `status <> 'closed'` filter, so closed tickets stayed in the courier and Business apps. 0169 is 0165 unchanged (every statement can safely run again); its check now covers every part (both functions, the customer chat, the rating pop-up, the export and both policies).
- Tests: db (all), bundle, check 267.

## ✅ 0168 applied (check returned true) — Resolved tickets close by themselves after 24 hours

- Applied in production by the owner (check returned true). No Vercel change.
- `close_stale_tickets()` now also closes **resolved** tickets 24 h after `resolved_at` (audit `ticket_auto_closed`, reason "resolved 24 hours ago"). Closed tickets already leave the customer site and the courier / Business apps (0165). The customer can still rate a ticket for 24 h after it closed.
- The job runs from the staff heartbeat (every 10 minutes), the customer Support page, the daily cron, and now also the courier and Business ticket pages.
- Tests: db `99zzz…_resolved_close_test.sql`; e2e ticket-queues 18/18, support-sessions 36/36, exports-tickets 23/23, partner 57/57, courier 112/112. Check 267. Help: support.

## Cart kept until the checkout is paid; My orders rows fit on phones (no SQL)

- No SQL and no Vercel change.
- **Cart:** "Place order" no longer empties the cart. The checkout is remembered (`pendingCheckout` in `src/lib/cart/store.ts`, key `cart:checkout:v1`, holding the order id and the items). `CartCheckoutSync` on the order page takes those items out of the cart once the payment is in: receipt sent (pending verification), paid online, from the wallet, or accepted. Items added later stay. An expired or cancelled unpaid checkout just forgets the link, and the cart stays.
- **My orders on phones:** each row now has the number and amount on the first line, the date and status under it, and Track on the right. Before, the parts were squeezed into one row and overlapped.
- Tests: e2e checkout (basket kept while waiting, emptied once the receipt is sent), account, wallet 49/49, online-payment 28/28, partner 57/57, delivery-pricing 8/8. Check 267.

## Cart, checkout and support in the app look; pick-up points as tappable cards (no SQL)

- No SQL and no Vercel change.
- **Same look as the account pages:** Cart, Checkout, Support (+ ticket page), Order confirmation and Track order now sit on the soft dotted `app-surface` background (new `layout.tsx` in each folder), with floating rounded-2xl cards and app-style titles. On Support, Help center, the ticket list (coloured ticket icons, status/priority under the title) and More use the `MenuGroup` / `MenuRow` rows; Report an issue / My tickets / More have small section headings.
- **Pick-up point** (was "Pickup shop"): the drop-down is replaced by tappable cards (`pickup-points`, `pickup-point` with `data-value` / `data-selected`). Each card shows the name, city, distance (after "Use my current location") and delivery fee. The nearest card is marked **Nearest**, and the chosen card shows the address, hours, phone and map. Customer texts now say "pick-up point" (en + am).
- Tests: e2e delivery-pricing 8/8, partner 57/57, checkout, collect-shop 26/26, support-sessions 36/36, fikir 67/67, storefront, languages 24/24, account, exports-tickets 23/23, marketplace 77/77. Check 267. Help: delivery-flow.

## ✅ 0167 applied (check returned true) — Dates are dd.mm.yyyy everywhere (22.09.2026)

- Applied in production by the owner (check returned true). No Vercel change.
- `src/lib/datetime.ts`: `formatDateTime` gives "22.09.2026, 14:05" and `formatDate` "22.09.2026" (Warsaw time, the same in English and Amharic). New helpers `formatDay` (yyyy-mm-dd → dd.mm.yyyy), `formatMonth` (09.2026), `formatTime` and `formatDatesIn` (rewrites dates inside free text). Every own `toLocaleDateString` / `Intl` date (admin dashboard, analytics, billing, payouts, earnings, sales report titles, shop Telegram, emails, monitoring alerts) now uses them. Raw yyyy-mm-dd values are formatted in Working hours, HR, documents, reports and the activity details.
- Date boxes: new `src/components/ui/date-input.tsx` (`DateInput`, kinds date / datetime / month) replaces all 63 native date/datetime/month inputs (admin, Business promotions, customer date of birth / ID). It shows and accepts 22.09.2026 (also 22/09/2026 or 2026-09-22) and has a calendar button that opens the native picker. Through the form `formdata` event it still sends 2026-09-22 / 2026-09-22T14:05 / 2026-09, so server code and URLs are unchanged. Layout classes go on the wrapper.
- Excel: `excelDates(wb)` (`src/lib/admin/excel-dates.ts`) runs before every workbook is written. Date cells get the format dd.mm.yyyy (hh:mm); text cells holding a plain day become real dates.
- Telegram: `line()` and the time stamps format dates. SQL 0167 changes the database texts: alert details, courier/shop payout notice, the shop licence bill line (MM.YYYY) and the automatic HR expiry tickets.
- Checked by crawling 400 admin pages, the courier app, the Business app (en + am) and the customer account pages: no "22 Dec", "December 2026" or 2026-12-22 is left. Texts saved before (old notifications/tickets) stay as they were.
- Tests: new unit test date-format. Updated monitoring, receipt-archive, telegram-format, sales-report, e2e phase7 and reports. Many e2e suites pass (export, personal-promo, reports, instore-clear, exports-tickets, payments-export, kpi, hr-identity, search-permissions, staff-duty, documents, shop-promotions, account, courier, identity, marketplace, phase7, promo-send, telegram-feed, users-section, partner, admin, languages). Check 267. All 66 help screenshots retaken; system-overview has a "Dates" section.

## ✅ 0166 applied (check returned true) — On duty = available for tickets; shift timer in the top bar; My working hours without the status list

- Applied in production by the owner (check returned true). No Vercel change.
- The "L1 / L2 / L3 tickets: Available / Not available" switch is gone. A ticket-queue member who is on duty with status Available gets tickets automatically. Break, Meeting, Lunch and Off duty stop new tickets. This is done by the trigger `profiles_duty_off_tickets` (now on `on_duty, work_status`) and the new `ticket_queue_members_available` (added to a queue while working = available). The migration also syncs everyone now. `staff_set_ticket_available` is kept, but the app no longer calls it.
- Top bar: `ShiftTimer` (`shift-timer.tsx`, testids `shift-timer` / `shift-time`) shows h:mm:ss since `on_duty_since` while on duty, plus the open-tickets badge. On phones it has no icon, and the search box has `min-w-0`.
- My working hours (account/hours) no longer shows "Every status change". The managers' Working hours page and the Excel export still have it.
- Tests: db queue_assign (+6). e2e: ticket-queues 18/18, staff-duty 21/21, admin, support-sessions, hr-identity, screen-lock, exports-tickets. Check 264. Help: duty, queues, system-overview (screenshots retaken).

## ✅ 0165 applied (check returned true) — Closed tickets leave all three apps at once; history kept and in Excel with every message

- Applied in production by the owner (check returned true). No Vercel change.
- A closed ticket and its conversation disappear at once (not after 24 h) from the customer website/app, the courier app and the Business app. This applies to RLS for customers, `customer_ticket_chat` / `customer_reply_ticket`, and `private.partner_ticket_visible` + `partner_tickets` (list, page, chat, reply and unread counts). An old link goes back to Support with "That ticket is closed…".
- Rating: the pop-up still asks for stars for 24 h after closing (`customer_ticket_to_rate`; `customer_rate_ticket` unchanged).
- Nothing is deleted. Staff see everything as before. Exports → Support tickets now uses `admin_support_tickets_export` (all apps incl. visitor/system, **App**, User ID, name, queue, priority) and a new **Conversations** sheet (`admin_support_ticket_messages`: every message, sender type, name, User ID, text, photo; staff notes marked).
- "Clear closed tickets" (export first) still exists and is the only thing that deletes tickets.
- Tests: db (sessions_support, tickets_orders30, ticket_chat +11). e2e: exports-tickets 23/23 (pop-up rating, Conversations sheet), courier 112, partner 57, ticket-queues 17, support-sessions 36, fikir 67, hr-identity 23. Check 264. Help: exports, support.

## Admin portal: same look as the website and apps; things moved to the right place (no SQL)

- Shared pieces (`src/components/admin/ui.tsx`), so every admin page changes at once:
  - `PageHeader` is a dark banner like the home banner (`admin-hero`, `bg-lines`, soft light; outline/ghost buttons see-through, links accent).
  - `Panel` is rounded-2xl with a tinted title bar and accent marker.
  - `SubTabs` are segmented pills (dark active pill at level 1).
  - `StatCard` takes `strong` (dark tile) and tone dots; the link is the tile itself.
  - Tables and frames are rounded-2xl.
- Shell: `app-surface` background, frosted `app-header` with the brand line, initials avatar, divider between work controls and Help/account. Sidebar has lines + soft light, gradient logo and active item.
- Dashboard: welcome banner with date, role and quick buttons (Payments to verify, Orders); stat tiles tinted with dark Revenue; **Needs your action** card beside **Recent orders**; chart below.
- Fixes:
  - `fieldClass` widths: `w-auto` / `w-40` were ignored (filters stacked full width, e.g. Orders). Now `admin-field` (width in the base layer), so page widths win.
  - Missing "Needs your action" label for /admin/queues.
  - "Off duty" no longer wraps on phones.
  - Phone header no longer 5 px too wide.
- Tests: check 264, e2e admin, admin-search (now picks an Abiye product), staff-duty, documents, ticket-queues, marketplace, shop-promotions, languages, storefront, long-lists, admin-help, staff-portal, reports, partner, screen-lock. All 66 help screenshots retaken; dashboard article updated.

## Home banner slides under the page again; phone category arrow no longer covers the name (no SQL)

- Owner feedback: keep the banner (and its video) pinned under the header on computers/tablets, with the page sliding up **over** it. Hero `md:sticky md:z-0`; the rest of the page is `home-content` (`relative z-10 bg-background`, rounded top + shadow). The video/picture layer stays `absolute`, so it still fills the banner. Phones scroll normally.
- Phone Shop by category cards: the icon and name stack, and the arrow sits in the top corner (`sm:` back to one row), so "Cosmetics" / "Electronics" (and the Amharic names) are not covered.
- e2e storefront: page slides over the pinned banner; phone (en + am) names not under the arrow.

## ✅ 0164 applied (check returned true) — Admin sees a shop's products and promotions; Abiye can remove any shop product (after approval too)

- Applied in production by the owner (check returned true). No Vercel change.
- Admin → Shops → a shop: new **Products** tab (`admin_shop_products`: every state as the shop sees it — live, waiting, not approved, hidden, deleted by the shop, removed by Abiye — with price, stock, sold, date) and **Promotions** tab (the shop's codes, approve/reject/revoke; `promotions.manage`).
- **Remove from website** (`admin_take_down_product`, `products.approve`, reason required): status draft, review rejected, note "Removed by Abiye: …", `taken_down_at/by`, waiting change closed, audited `product_taken_down`. The shop sees "removed by Abiye" + reason and cannot list it again; editing sends it back to Product approvals. **Put back on the website** (`admin_restore_product`, audited). Approval clears the mark (`products_clear_takedown` trigger). Also on the partner product's admin page.
- Tests: db (marketplace_products +11), e2e marketplace 77/77, shop-promotions 17/17, check 264. Help: shops (new screenshot shops-products; screens script takes a `then` click), products.

## Admin: one Log out (in the status menu); home banner pinned, video fills it again (no SQL)

- Admin header: the separate Sign out icon is removed; **Log out** is in the status menu (`work-status-logout`). e2e admin / staff-duty / ticket-queues sign out through the menu.
- Home banner (owner feedback, 3rd round): on computers/tablets it is `md:sticky` right under the header (`--site-top`, `site-top-height.tsx`) with `z-30`, so the sections below scroll **beneath** it (never over it). Phones scroll normally. The picture/video layer is back to `absolute` (the fixed layer showed the video at the window's size, so part of it was missing).
- Tests: storefront (pinned + never covered), staff-duty 20/20, ticket-queues 17/17, admin, check 264.

## ✅ 0163 applied (check returned true) — Working hours: Break / Meeting / Lunch status, daily log + Excel; no security alert for duty

Applied in production by the owner (check returned true). No Vercel change.

- **Security alert fix:** going on / off duty changed `profiles`, and every profile change was sent to the Telegram security group as "Admin action". `private.audit_row_change` now ignores changes to only `on_duty`, `on_duty_since`, `last_auto_assigned_at`, `work_status`, `work_status_since` (and `last_active_at`); duty keeps its own activity entries (`staff_duty_on/off`, `work_status_set`).
- **Status:** `profiles.work_status` (available / break / meeting / lunch; empty when off duty) + `work_status_since`; `staff_set_work_status(status)` (off duty → starts the duty in that status in one step; back to Available picks up waiting work). `pick_on_duty_staff` gives new orders / tickets only to Available staff.
- **Log:** `public.staff_work_log` (RLS: own rows, or staff.duty_manage; no writes from the API), filled by a trigger on profiles (one row per period: on_duty / break / meeting / lunch, set by self / manager / system). Staff already on duty start a period when 0163 runs.
- **Report:** `staff_work_report(from, to, user, status)` (days in the site time zone, max 1 year; others' hours need staff.duty_manage). `admin_log_export` accepts `work_hours`.
- **App:** header status menu (`DutyToggle`): Available (on duty), Break, Meeting, Lunch, Off duty, My working hours, Log out; shows time in the current status and today's totals. `/admin/account/hours` (own hours). Duty board: status badges (Break / Meeting / Lunch + since) and a **Working hours** tab with filters (dates, person, team, status), totals, per-day lines and every status change; **Download Excel** (Super Admin): sheets "Per day" and "Every status change" with filters (`/admin/duty/hours-export`).
- Help: duty (+ new screenshot), my-account, system-overview. Tests: db `…_work_status_test.sql` (22), e2e staff-duty 20/20, screen-lock, exports-tickets, monitoring.

## Home: category Back buttons, no sub-category counts, banner never covered (no SQL)

- Owner: the page sliding over the banner hid it → the banner scrolls normally again; its background picture/video stays still behind it on computers/tablets (fixed layer clipped to the banner).
- Category cards no longer show "N categories" (`home.categoryCount` removed).
- **Back:** the open category / Shop for panel has a Back button (`home-browse-back`, closes it); department / filtered catalog pages have "← Back" (`src/components/shop/back-button.tsx`) — one step back when the visitor came from inside the site (`nav-memory.tsx`, sessionStorage), otherwise to Home.
- Tests: storefront (count gone, panel Back, page Back step by step, banner not covered), languages, marketplace, check 264.

## Home banner stays still, bouncing Ask button, same look across the apps (no SQL)

- **Home banner (changed after owner feedback):** the banner scrolls with the page and nothing slides over it; on computers/tablets its picture/video layer is `md:fixed` inside a `[clip-path:inset(0)]` banner, so the background stays still while the banner moves.
- **Ask Abi / Fiki button:** `.fiki-bounce` hops every 4 s (paused on hover, off for reduced motion).
- **Apps (customer account, Business, courier):** shared styling in `globals.css` — `.app-surface` (soft colour wash + dots behind every screen; courier/business layouts and the new `src/app/(shop)/account/layout.tsx`), floating card shadows, `.app-header` gradient line, `.app-list` coloured icon tiles (six colours by row), `.app-stats` tinted tiles. `ProfileCard`, the strong StatGrid tile, the Business Home “Orders in progress” card, the wallet balance and both side-menu headers use the dark banner look (lines + glows). Courier GO button has a breathing ring.
- Tests: check 264, e2e storefront, partner 57/57, courier 112/112, marketplace 70/70, languages, account.

## ✅ 0162 applied (check returned true) — Home page top banner can play a short background video

Applied in production by the owner (check returned true). No Vercel change.

- **Admin → Settings → Homepage → Hero background video**: upload an MP4 or WebM (up to 30 MB; short clips under 10 MB load fastest). It plays silently on a loop behind the headline (`autoplay muted loop playsinline`); the hero image stays as the poster while it loads and for visitors who turned off motion. **Remove video** goes back to the image.
- The browser uploads to `site-assets/branding/<uuid>.(mp4|webm)`; `setHeroVideo` checks the file's first bytes and size (range request, no full download) and deletes a wrong file; the old video is removed when replaced. SQL 0162 lets the site-assets bucket take MP4 / WebM up to 30 MB (pictures stay limited to 5 MB by the website's check).
- Help: settings article + screenshot. Tests: db (bucket), e2e languages 24/24 (fake video refused, real header linked, plays on Home, removed).

## ✅ Home page: expandable Shop by category / Shop for, livelier visitor page (no migration)

No SQL and no Vercel change.

- **Shop by category** (visitors and signed-in customers) is one panel (`src/components/shop/home-browse.tsx`): a coloured card per department (icon, number of categories, description on computers). Tapping a card opens its categories underneath (All <department> + each category); tapping again closes it.
- **Shop for**: Women / Men / Kids tiles; tapping one opens All for them + each department filtered for them (`/<department>?for=…`). One panel open at a time.
- **Visitor page backgrounds**: hero with fine diagonal lines and slow floating light (still for reduced motion), soft colour mesh behind the numbers bar, the browse panel and Visit us; dotted band behind How it works; patterned Grow-with-us cards; cards lift on hover. New CSS utilities `bg-mesh`, `bg-dots`, `bg-lines`, `float-slow`.
- Tests: e2e storefront (open / close categories, Shop for panel, phone reaches a category), languages 21/21.

## ✅ 0161 applied (check returned true) — Business app: Home (orders in progress + numbers) and Orders (history); Fees → Payments · Courier app: Notifications inside Settings, house icon for Home

Applied in production by the owner (check returned true). No Vercel change.

- **Business app Home** (`/business`, menu **Home** with the house icon and the waiting badge): only orders in progress — a card with the number of orders in progress and the shop's share of them, tiles To accept (red when waiting) / To pack / Packed / Courier coming / Ready for pickup / Coming soon (each jumps to its list), then the orders to act on. Finished orders are no longer on Home.
- **Business app Orders** (`/business/orders`): order history for 7 days / 30 days / 90 days / 1 year — Orders, Collected, Cancelled, Your share, and each finished order (sold or pick-up, collected with the share and refunds, or cancelled with the reason). SQL `business_order_history(p_days)` (7–365, max 1,000 rows, no customer details).
- **Fees → Payments** in the Business menu (same page, `/business/billing`).
- **Courier app:** Notifications moved from the side menu into **Settings** (the unread count shows on Settings in the menu and on the Notifications row); Home uses a house icon.
- Tests: db (history: in-progress excluded, collected listed with share, customers refused), e2e marketplace (Home numbers, finished order leaves Home, history row), courier (Notifications via Settings, house icon).

## ✅ Fix: "Notifications stuck" alert after changing App sounds, and "[no value]" in its details (no migration)

No SQL and no Vercel change.

- Cause: changing a sound in Admin → App sounds logs an admin change for the Monitoring group, but the upload action did not send it, so the 2 messages waited until another page sent messages → Grafana's "Notifications stuck". The action now sends at once (`telegramSoon`).
- Safety net: when Grafana reads `/api/metrics` (every minute, valid token + rate limit) and something has waited 10+ minutes, the website sends the waiting notifications (`dispatchSoon`), so a message no page sent goes out within a minute.
- Details are never empty any more ("[no value]"): stuck notifications list kind and channel (e.g. "Telegram: admin action ×2"); other alerts without items show their IDs or "–".
- Tests: unit (monitoring), e2e monitoring 22/22.

## ✅ 0160 applied (check returned true) — App sounds: courier going online / offline, Business app new-order sound, all managed in Admin → App sounds

Applied in production by the owner (check returned true). No Vercel change.

- **Admin → App sounds** (System menu): Courier app new delivery (ringtone), Going online, Going offline, and Business app New order. Each uses a built-in sound until a file is uploaded (MP3 / OGG / WAV / M4A, max 2 MB, content-checked); **Use the built-in sound** removes it; **Play built-in sound** previews it. Courier sounds need the Couriers permission, the shop sound the Shops (partners) permission. The Ringtone tab on Couriers & delivery moved here (one place). Changes are logged as “App sound changed”.
- **Courier app:** GO / Start work plays the going-online sound, Go off duty (Home and the location-off cover) the going-offline sound. Sound is unlocked by the tap itself so phones allow it.
- **Business app:** a new paid order the shop has not accepted rings (repeating chime or the uploaded sound, vibration, “New order!” banner) — checked every 20 s while the app is open — until someone taps the banner or the order is accepted.
- SQL: `admin_set_app_sound`, `app_sounds()`, `merchant_new_order_signal()`. Help: new article `app-sounds` (+ screenshot); couriers-delivery, delivery-flow and system-overview updated.
- Tests: db (sounds + shop signal), e2e courier 112/112 (upload/refuse/remove, online + offline sounds), marketplace 67/67 (new-order alert, stops after tap), partner 57/57, courier-distance 23/23, collect-shop 26/26, exports-tickets 21/21; `npm run check` 263 unit tests.

## ✅ Courier app: going online reads the phone's current position (no migration)

No SQL and no Vercel change.

- **GO / Start work** always takes a fresh GPS reading (`currentPosition`: `maximumAge: 0`, high accuracy, up to 25 s) and sends it with `courier_start_work`; a cached position is no longer accepted.
- The Home map shows the courier at that position straight away (`courier:position` event from `StartWork` → `CourierHomeMap`).
- Tests: e2e courier 106/106 (position on the map after going online), partner 57/57, courier-distance 23/23.

## ✅ Courier app: Google Maps opens by itself after accepting (no migration)

No SQL and no Vercel change.

- Accepting a ring or taking an open job now goes to Home with `?go=1`; when there is a next stop with a location, `AutoNavigate` (`src/components/courier/auto-navigate.tsx`) removes the flag from the address and opens Google Maps directions to the shop (the Google Maps app on phones that have it). Coming back to the app does not open Maps again; **Navigate** on Home opens it again.
- Tests: e2e marketplace 65/65 (Maps opens once, not again on back), partner 57/57, courier 105/105.

## ✅ 0159 applied (check returned true) — Couriers rung only when the order is packed · courier Home routes to the shop · no User ID in the side menus · fewer texts in the courier app

Applied in production by the owner (check returned true). No Vercel change.

- **Ringing waits for packing:** couriers are rung when the last shop presses **Packed** (`merchant_part_ready` → `start_courier_search`), no longer when every shop accepts. `private.order_waiting_for_shops` now means "not packed at every shop yet", so the ringing, the open list (`courier_available` / `courier_take`) and staff **Ring couriers again** (`order_not_ready`) all wait. `after_shop_accept` still marks the order accepted and tells the customer. Orders with only Abiye's items still ring at payment.
- **Courier Home navigation:** after accepting, Home shows the next stop (`courier_next_stop()`: the nearest packed shop to collect from, then the pick-up shop while on the way) — the map shows only that shop and the road route from the courier's last position (`courier_location_me` now returns `lat` / `lng`; `roadRoute`), with minutes / km and a **Navigate** button that opens Google Maps directions.
- **Courier app texts removed:** On/Off duty pill (top right), "Location on…" banner (a hidden marker stays for tests), "Changed phone?" (a new phone takes over by itself when it sends its location), "Jobs within N km" and "You are on duty". The middle shows "You're online" + Go off duty.
- **Side menus (customer, courier, Business):** name only — the User ID is on Personal details.
- Admin help updated (delivery-flow, order-lifecycle, orders, system overview).
- Tests: db order_flow (packed before ringing, staff re-ring refused, next stop, permissions), courier_distance; e2e courier 105/105, marketplace 63/63 (navigation card), partner 57/57, courier-distance 23/23, collect-shop 26/26, exports-tickets 21/21, identity 47/47, languages, terms, fikir 67/67.

## ✅ Customer app: same layout as the courier and Business apps (no migration)

No SQL and no Vercel change.

- **Side menu** (☰ top left): rows restyled like the courier/Business drawer (rounded rows, current page highlighted, support badge in the row, red dot on ☰); language and Sign out at the bottom.
- **Personal details** `/account/details`: profile card (photo or initials, name, User ID, Verified / Not verified), then grouped rows with icons — About me (name, date of birth, sex), Contact (email, phone), Delivery (city, address) — and “Change delivery details”; Identity group (verify / optional ID) only when it applies.
- **Wallet**: balance card, Waiting / Maximum tiles, Top up, History list. **My orders** (with count), **My discounts** (offer cards) and **Settings** (icon tiles) use the same title and card style.
- **One place per feature:** no back links on pages opened from the menu (Wallet, My discounts, My orders, Settings, Personal details); Notifications stays inside Settings.
- **Install app** is no longer in the footer (visitors or signed-in): it is offered by the phone pop-up (“Get the app”) and on the help center page only.
- Tests: e2e account, collect-shop 26/26, profile-activity 24/24, member-id, phone-accounts, exports-tickets, hr-identity, identity 47/47, wallet 49/49, personal-promo, checkout, storefront, languages, support-sessions 36/36, customer-admin 33/33.

## ✅ 0158 applied (check returned true) — Courier and Business apps: side menu like the customer app · courier home map with a centred GO button · Business opens on Orders · one place per feature

Applied in production by the owner (check returned true). No Vercel change.

- **Side menu (both apps):** ☰ at the top left opens a drawer (`src/components/app-ui/app-drawer.tsx`) with the profile header (photo or Verify, name, User ID, “Personal details ›”), grouped rows with badges, language and Sign out. A red dot on ☰ when any row has a badge. Bottom tab bars removed (`courier-nav.tsx`, `business-nav.tsx`, `app-profile-circle.tsx` deleted).
- **Courier home** `/courier`: map of active shops with a location (green = sells, blue = pick-up; `courier_map_shops()`, 0158, couriers only) + the courier's own position and ring radius (when location is allowed, or with the locate button). The bottom sheet holds the big round **GO / Start work** button, or “You're online” + Go off duty + “Changed phone?”, then offers and jobs. `/courier/duty` redirects to Home. The header shows only an On/Off duty pill.
- **Business home** `/business` is **Orders**: count tiles (To prepare / Courier coming / Ready for pickup) that jump to their sections, then the order cards.
- **One place per feature:** payouts + bank only under **Payouts & bank** (removed from My pay / Sales and from Personal details); Telegram only in Business **Settings**; customer feedback only in the menu; Start work / Go off duty only on courier Home; no back links or duplicate menu rows on pages.
- **New pages:** courier `/courier/settings` (phone alerts, change password); Business `/business/account` (Personal details) and `/business/settings` (Telegram, change password). Courier `/courier/profile` is now Personal details (contact, change phone, vehicle & licence, identity).
- **Layout parts** `src/components/app-ui/details.tsx`: `AppPageTitle`, `ProfileCard`, `DetailGroup` / `DetailRow`, `StatGrid`; used on all app pages. `PaymentHistory` got `showBank`.
- Tests: db `courier_map_test` (6); e2e courier 105/105, partner 57/57, marketplace 62/62, identity 47/47, languages 21/21, terms, fikir 67/67, feedback-kb 21/21, shop-telegram 17/17, courier-distance 23/23 updated to the menu.

## ✅ Admin help — “Help” at the top right of the admin portal (no migration)

No SQL and no Vercel change.

- **Help button** in the admin top bar opens the article for the page you are on (longest matching section address; account, HR, billing, search and other pages below a section open their section's article), else the help center.
- **Help center** `/admin/help`: “How it works” overviews (system, order lifecycle, money, delivery, permissions, my account) + one article per admin menu section (52 articles, 63 screenshots), grouped like the menu, with search over the article text. Each article explains every option of its page with screenshots, links to related articles and “Open this page”.
- **Visibility** follows the menu: a section's article only for people who can open the section (Super Admin-only sections only for the Super Admin); overviews by `anyOf`. Screenshots are served by `/admin/help/screens/<name>` only to staff who may read the article (private cache).
- **Content:** `src/content/admin-help/manifest.json` (slug, title, group, route, also, anyOf, summary, sources, shots) + `articles/<slug>.md` (## / ### headings, `-` lists with indented sub-items, `1.` steps, `> tip`, `![caption](shot)`, `**bold**`, `[text](/admin/…)`, `[text](help:slug)`) + `screens/<name>.jpg`.
- **Staying up to date (enforced):** `npm run help:screens [-- slugs]` retakes screenshots on the local server; `npm run help:sync` records a hash of each article and of its source code in `reviewed.json` and refuses an article whose code changed while the article did not (`--force <slug>` after checking it still matches). `tests/unit/admin-help.test.ts`: every menu section has an article, files/screenshots/sources exist, nothing is out of date. Rule added to CLAUDE.md.
- Knowledge base: the “Published —” option now names the help center it appears on.
- Tests: unit admin-help (4), e2e `admin-help` 19/19.

## ✅ 0157 applied (check returned true) — Help center in the browser · no explanation texts in the apps · simpler app menus

Applied in production by the owner (check returned true). No Vercel change.

- **Help center outside the apps:** courier and Business help articles are public (0157 RLS: published articles of every app readable by anyone; drafts only for kb.manage / fikir.rules / fikir.insights). New public pages `/help/courier`, `/help/business` (+ `/[slug]`) on the customer address. `helpUrl()` builds the full address (customer host); links open with `target="_blank"` so the installed app hands them to the browser. In-app `/courier/kb` and `/business/kb` are gone (the addresses redirect to the help center).
- **Support:** courier Profile and Business Shop settings → "Support" (Fiki chat + tickets, was "Help & requests") and "Help center" (opens in the browser). The Support page also has a "Help center" row (`help-center`); Fiki's article links open in the browser. Customer Support page: "Help center" (opens `/kb` in a new tab).
- **Simpler app menus:** new `MenuGroup` / `MenuRow` (`src/components/app-ui/menu.tsx`) — phone-style settings list with icons and chevrons — on the courier Profile and Business Shop settings (Staff / Payouts / Fees, Support / Help center / Terms / Password).
- **Explanation texts removed** (features only; explanations live in the help center): courier app (start work, location overlay, phone alerts, install card, jobs, notifications, pay), Business app (team, products, promotions, payouts, Telegram, hand-over notes, feedback, shop location), customer website (checkout notes, pick-up hints, cart note, account hints, wallet, reviews, identity intro, Support intro, Fiki intro), admin portal (48 static page descriptions, 56 field hints, 75 explanation paragraphs; data in headers such as counts and IDs stays). Errors, warnings, confirmations and status messages stay (shortened).
- Tests: db `99zzzzv_knowledge_base_fikir_test.sql` updated (visitors read courier/shop articles; nobody sees drafts without the permission); e2e fikir 67/67 (public help centers, no customer Fiki button on them, Help center opens in the browser, old address redirects, Fiki links to /help/courier with target _blank), courier 102/102, partner 57/57, marketplace 62/62, storefront, checkout, collect-shop, delivery-pricing, courier-distance, identity, admin, account, languages, shop-telegram, wallet, feedback-kb, services, ads, landing, pwa; check, test:db, test:db:bundle; fresh DB check t, t.

## ✅ 0156 applied (check returned true) — Start work with the phone's location · couriers rung within N km · delivery fee by distance · Abiye's delivery commission · home delivery off

Applied in production by the owner (check returned true). Super Admin setup: Couriers & delivery → Delivery settings → "Delivery price by distance & Abiye's commission": set the numbers, tick "Price by distance", Save prices (off until then: city prices). Couriers & delivery → Dispatch → "Ring couriers within (km of the shop)" (default 10 km).

- **Courier app:** Start work no longer shows cities. `/courier/duty` has one button "Allow location and start work" (`StartWork`, testid `start-work`) → `courier_start_work(lat, lng, accuracy, device)`; refused without a location (`location_required`, new error code in errors.ts, both messages files and ADMIN_MESSAGES). `courier_set_duty(true, …)` now raises `location_required` (off duty only). Each phone has a random id (`src/lib/courier/device.ts`, localStorage); `courier_set_location(…, p_device)` makes the phone that sends a location the tracked one at once (changing phones), the same phone at most every 15 s. While on duty, location blocked/off covers the app (`courier-location-off` overlay with Try again / Go off duty). `courier_location_me()` for the app.
- **Ringing:** `private.couriers_for_order` = on duty, fresh location within `courier.radius_km` (1–200, default 10) of the shops the order is collected from (`private.order_from_shops`: marketplace parts + house shop for Abiye items); if none of those shops has a location, every courier on duty. `courier_available()` uses the same rule (no zone filter). `courier_shop_km` measures to those shops. `admin_set_courier_dispatch(idle, fresh, radius)` (radius kept when not given); `order_flow_settings()` has `radius_km`.
- **Delivery fee:** new private setting `delivery_pricing` {enabled, base_etb, per_km_etb, min_etb, max_etb, road_factor 1–3, commission_pct}. `private.delivery_km_between(from shops, pick-up shop)` = farthest selling shop straight line × road factor (null when any location is missing); `private.distance_delivery_fee(km)` = base + per km × km, clamped, whole ETB (null when off). `create_order` (pick-up shop branch) uses it, else the city price; discounts / free threshold / extra stops as before; stores `orders.delivery_km` and `orders.courier_commission_pct`. `public.pickup_shop_fees(product ids)` (anon) gives checkout the same fee per pick-up shop; `public_partner_shops()` now returns lat/lng.
- **Commission:** trigger `courier_earnings_commission` (runs before trip pay) pays the courier `amount × (100 − pct) %` and stores `courier_earnings.commission_etb`. `courier_offers_me`, `courier_available`, `admin_dispatch_orders` show the pay after commission (`private.courier_pay_of`).
- **Who sets money:** `admin_set_delivery_pricing` = `settings.manage` + Super Admin (audit `delivery_pricing_set`); `admin_delivery_pricing()` readable with settings.manage (others see it read-only). Radius: `orders.manage`.
- **Home delivery:** switched off once by the migration (`delivery_enabled=false`, flag `home_delivery_removed`); the Delivery settings checkbox is now "Home delivery to the customer's address (off: customers choose a pick-up shop)". Local seed keeps it on so the older checkout tests still run.
- **Checkout:** "Pick up at a pick-up shop near you"; "Use my current location" (`near-me`) sorts pick-up shops by distance in the browser (the customer's position is never sent) and chooses the nearest; each shop shows its fee for this cart; chosen shop shows the delivery km (`pickup-distance`).
- **Admin:** Couriers list "Location" column (tracked / old / none) instead of cities; Dispatch lists couriers on duty (rung by distance).
- Tests: new `99zzzzzzzzzzzzzzzzzzzzzzz_distance_fee_test.sql` (prices, permissions, quote, order fee, city fallback, max, home delivery off, radius, stale location, commission earnings, dispatch pay); courier distance test (start work, phone change); e2e `delivery-pricing.smoke.cjs` 8/8, courier-distance 23/23, courier 102/102 (start work with location; e2e fakes the position on the http test hosts), partner 57/57, checkout, collect-shop 26/26, marketplace 62/62, admin, identity 47/47, languages 21/21; check, test:db, test:db:bundle; fresh DB check t, t.

## ✅ 0155 applied (check returned true) — Admin map: each courier's way to the shop (Couriers & delivery → Map)

Applied in production by the owner (check returned true).

- `public.admin_courier_routes()` (`couriers.manage`): for couriers on duty with a location, their assigned orders not picked up yet (confirmed/processing, `picked_up_at` null) and the order's shops with a saved location whose part is not collected/cancelled, with straight-line km. DB tests in the courier distance test (route shown, shop user refused, gone after collection).
- `src/lib/geo/route.ts`: road route via an OSRM-compatible router (default the public OpenStreetMap router `router.project-osrm.org`, `ROUTER_URL` overrides; tests use the fake on port 4610). Called on the server only (no CSP change); points rounded to ~50 m, cached 5 minutes, 4 s timeout; falls back to a dashed straight line. At most 40 courier→shop lines.
- Map: purple line per courier→shop (popup/tooltip: courier, shop, orders, km, minutes); table "On the way to the shop" under the map (`courier-route-row`).
- Tests: courier-distance e2e 20/20 (route drawn, 4.32 km / ~10 min from the fake router, gone after collection), courier 99/99, admin, check, test:db, test:db:bundle; fresh DB check t, t.

## Admin → Couriers & delivery → Map: couriers on duty and shops on a map (no migration)

- New "Map" tab (`couriers.manage`): Leaflet (`leaflet` 1.9.4, bundled) with OpenStreetMap tiles (`src/components/admin/courier-map.tsx`). Couriers on duty at their last location from the courier app (`admin_courier_locations`): green = free, orange = on a delivery, grey = location older than the setting; name labels, popup with User ID, deliveries now, time and accuracy. Shops with a saved location are blue squares. Refreshes every 30 seconds; couriers on duty without a location are listed under the map.
- CSP `img-src` now allows `https://tile.openstreetmap.org` (images only). Markers are drawn in the page (no external icon files).
- Tests: courier-distance e2e 17/17 (map shows the courier and the shop, no page errors), courier 99/99, admin; csp unit test updated.

## Couriers rung by distance to the shop (+ idle too long first) — ✅ 0154 applied (check returned true)

- **Courier location:** while on duty the courier app (`LocationTracker` in `src/app/courier/layout.tsx`) sends the phone's position about once a minute (sooner after moving 150 m, never faster than 20 s; the database ignores updates within 15 s) through `reportCourierLocation` → `courier_set_location`. Stored on `courier_profiles.last_lat/last_lng/last_accuracy_m/last_located_at`, readable only by the courier and `couriers.manage`; removed when the courier goes off duty (trigger `courier_profiles_clear_location`). A bar shows "Location on" or asks to allow location. Phones stop sending when the app is closed.
- **Shop location (fixed, never tracked):** `partner_shops.lat/lng/location_label/location_set_at/location_set_by`. The owner sets it in Business app → Shop settings (`ShopLocationPicker`): search the address (OpenStreetMap Nominatim via `src/lib/geo/geocode.ts`, server-side, rate-limited, only the typed text is sent; `GEOCODER_URL` overrides) or "Use my current location", check it on the map, save (`merchant_set_shop_location`, owner only; agents see it). Admin → Partner shops → a shop can set it too (`admin_set_shop_location`, `partners.manage`). Saving also sets the checkout map link; logged as `shop_location_set`.
- **Ringing order** (`private.offer_next_courier`): free couriers first → couriers idle longer than `courier.idle_priority_minutes` (default 45, 0 = off), longest idle first → nearest to the order's shop(s) (`private.courier_shop_km`, straight-line km from a location fresher than `location_fresh_minutes`, default 10) → no fresh location last. `courier_offers.distance_km` is stored and shown on the courier's ring ("2.4 km from you to the shop") and on the admin order page.
- **Admin → Couriers → Dispatch:** "Which courier is rung first" (idle minutes, location freshness; `admin_set_courier_dispatch`, `orders.manage`); "Online now" shows each courier's last location (`admin_courier_locations`, `couriers.manage`). Permissions-Policy now allows `geolocation=(self)`.
- Tests: db `99zzzzzzzzzzzzzzzzzzzzzz_courier_distance_test.sql` (29), e2e `courier-distance` 14/14 (needs `GEOCODER_URL=http://127.0.0.1:4610`, fake in `fake-scanner.cjs`), courier 99/99, partner 57/57, identity 47/47, collect-shop 26/26, checkout, admin, languages.
- Applied in production by the owner (check returned true). No Vercel change needed.

## Order page: the order-number remark line is back; smaller category boxes (no migration)

- "Pay by bank transfer" shows one highlighted line again: "Write your order number **ET-…** as the reason / remark." (`order.stepRemark` with `<b>`, testid `pay-remark`); the numbered list stays removed.
- Home "Shop by Category": compact tiles on phones (icon left, label right, about 50px tall instead of about 95px; smaller icon box, less padding and gap). Larger screens unchanged in layout.
- Tests: checkout (remark line, no numbered list), storefront.

## Order page without the numbered payment steps; search in Admin → Knowledge base → Articles (no migration)

- Order page (`/order-success/[id]`), "Pay by bank transfer": the 4 numbered steps are removed (the "How do I pay?" link, amount, bank details and receipt upload stay). Texts `order.stepTransfer/stepRemark/stepUpload/stepVerify` removed.
- Admin → Knowledge base → Articles: a search box (`kb-search`, `?q=`) over title, address, category, short description and text in English and Amharic; works together with the status filter; "Clear" resets it. The term is cleaned with `sanitizeSearchTerm` before it goes into the filter.
- Tests: fikir e2e 61/61, checkout.

## Home page: smaller category labels in "Shop by Category" (no migration)

- Category names are 12px on phones (14px on larger screens, was 14 / 18px); the icon boxes and card padding are a little smaller to match. `src/app/(shop)/page.tsx` (testid `home-category-name`).

## Customer side menu: User ID number next to the name, Personal details under it (no migration)

- Menu header: the name with only the User ID number beside it (`drawer-user-id`, screen readers still hear "User ID …"); the line under the name is now a "Personal details ›" link (`drawer-details`) instead of "User ID …". The separate Personal details row is gone; Home stays at the top.
- Tests: collect-shop 26/26, exports-tickets 21/21, identity 47/47, languages 21/21.

## Verification: no "verify by <date>" banner; blue upload buttons for the ID photos (no migration)

- `IdentityBanner` now shows only once the days are over and ordering / work is blocked (not while there are days left, not while a check waits for review, not on the verification page). Before that the profile circle says "Verify". Removed the `bannerDue` / `bannerPending` texts.
- ID document form: "Photo of the front / back" are blue upload buttons (`DocFile`, testids `identity-front-button` / `-name`), different from the green Send button; after choosing they show the file name with "Change". The expiry date field no longer sticks out on iPhone.
- Tests: identity e2e 47/47, courier 99/99, partner 57/57, languages 21/21.

## Notification when the selfie or ID document is rejected — ✅ 0153 applied (check returned true)

- 0153 extends the 0152 trigger (`private.identity_approved_notice`): a pending → rejected check now queues `customer_identity_rejected` (email + phone notification if turned on) with the part, the reason staff wrote and "send a new one", pointing to the right app (shop / courier / Business). The email adds a tip (light/face in the circle, or whole ID sharp, no glare).
- Couriers also get "Selfie / ID document not accepted" with the reason in the courier app's Notifications tab (Open → verification).
- Tests: `tests/unit/identity-notice.test.ts` (3), db identity test (51 checks), identity e2e 43/43, courier 99/99.
- Applied in production by the owner (check returned true).

## Notification when the selfie or ID document is approved — ✅ 0152 applied (check returned true)

- When staff approve a selfie or ID document, the trigger `identity_checks_approved_notice` (`private.identity_approved_notice`) queues `customer_identity_approved`: an email, plus a phone notification if the person turned notifications on. The text says what to do next (send the other part, wait for it, or "you're verified") and points to the right app (shop / courier / Business).
- Couriers also get a row in the courier app's Notifications tab (`courier_notifications.kind = 'identity'`) with an Open link to the verification page.
- Nothing is sent for a rejection; the person sees the reason on the verification page.
- Texts: `src/lib/push/templates.ts`, `src/lib/email/templates.ts`. Tests: `tests/unit/identity-notice.test.ts`, db identity test (49 checks), identity e2e 42/42, courier 99/99.
- Applied in production by the owner (check returned true).

## Selfie and ID document verified separately — ✅ 0151 applied (check returned true)

- The verification page has two steps, **1. Selfie** and **2. ID document**, each sent with its own button and with its own status (waiting / rejected with the reason / approved). If only one is rejected, only that one is sent again.
- **Verified = both approved** (orders, courier duty, Business app unblock). An approved selfie still becomes the profile photo straight away.
- Admin → Identity checks: each part is its own check (column "What": Selfie / ID document). Reviewing an ID document shows the person's selfie next to it to compare, and the other way round. "Not verified yet" shows what is missing per part. Account page: "Ask to verify again" can ask for the selfie, the ID document or both.
- 0151: `identity_checks.part` (selfie | document), one waiting check per part, `customer_accounts.selfie_verified_at / document_verified_at`; new `submit_identity_selfie`, `submit_identity_document`; `submit_identity_check` (0150) kept for older app versions (sends both). Existing checks are split into the two parts with the same status.
- Applied by the owner in the Supabase SQL Editor.

## Selfie: green face circle and a photo quality check (no migration)

- The live camera (customer site, courier app, Business app; one shared form) shows a **green circle** with the rest dimmed and the hint "Fit your whole face inside the green circle and hold still."
- The saved selfie is the square the person sees (so the face in the circle is the photo and the profile photo).
- On "Take photo" a quick check of the circle area refuses **too dark**, **too bright** or **blurred** photos with a hint to try again (`quality()` in `src/components/identity/identity-form.tsx`). Staff still make the decision.
- Test: `identity.smoke.cjs` checks the circle and that a dark camera is refused.

## Courier and Business apps: Verify in the profile circle (no migration)

- The header icon (truck / shop) is now a profile circle: **Verify** (shield) until the person is verified, opening the selfie + ID page; then their approved selfie; otherwise the app icon. Component `src/components/identity/app-profile-circle.tsx`.
- Tests: `identity.smoke.cjs` covers both apps (it creates and removes its own partner shop; linking a user to the in-house "Abiye" shop breaks other tests' orders). `courier.smoke.cjs`: a count compared as text fixed.

## Customer side menu tidied (no migration)

- Side menu is now: Home, Personal details · My account (Wallet, My discounts, My orders) · **Help & support**, **Settings** · Language · Sign out.
- **Not verified yet:** the profile circle at the top of the side menu shows a shield with **Verify** and opens the selfie + ID page. Once approved it shows their photo and nothing about verifying (no menu row, no Personal details row).
- **Contact, About us, Terms & Agreement and Privacy policy** moved inside Help & support (a "More" list under the tickets).
- **Sign out** is only at the bottom of the side menu (removed from Settings). Settings: theme, notifications, app version.
- Personal details shows a Verify identity row only until verified.
- Test: `tests/e2e/collect-shop.smoke.cjs` checks the new menu.

## Identity verification: live selfie + Fayda/passport — ✅ 0150 applied (check returned true)

- **Who:** every app user (customers, couriers, shop users). Staff are never asked. New sign-ups must verify before they can order or work; **existing users have 14 days** from when 0150 is applied.
- **What they send** (Account → Verify identity; courier app and Business app → Verification): a **selfie from the live front camera** (no gallery), and a **Fayda or passport** (number, optional expiry, front photo/PDF, back for Fayda). Files are virus-scanned and stored in the private `identity-checks` bucket; the person can **never open them again**, only reviewers with `identity.verify` can.
- **Blocked until verified:** ordering (`create_order_for_user`), courier going on duty / accepting offers, and the whole Business app (it shows the verification form instead). Customers can still browse; a banner asks them to verify.
- **Admin:** Users → **Identity checks** (badge for waiting checks): Waiting / Not verified yet / Approved / Rejected. Open a check to see selfie, document and ID number, then **Approve** (the selfie is copied to the `profile-photos` bucket and becomes the profile photo — side menu, account page) or **Reject** with a reason the person sees, after which they can send again. Account pages have an Identity card with **Ask to verify again**. A Super Admin (settings.manage) can switch checks off/on on that page.
- Permission `identity.verify` goes to roles that have customers.approve or app_users.manage (plus Super Admin). Every step is in the activity log.
- `next.config.ts`: Permissions-Policy is now `camera=(self)` (it was `camera=()`, which blocked the camera everywhere).
- Local dev/tests: the seed and `db-tests/_helpers.sql` switch checks off; `identity_verification_test.sql` and `tests/e2e/identity.smoke.cjs` switch them on.
- Applied by the owner in the Supabase SQL Editor; existing users have 14 days from that day.

## Excel exports: "everything" per customer, courier, staff member, shop user and shop (no migration)

- Reports → Excel exports now has a box for each kind of account at the top: **Customer** (User ID; also phone or email when it matches one customer), **Courier**, **Staff**, **Shop user** (choose from a list) and **Shop** (choose a shop). Each box gives one Excel file with a sheet per section.
- A User ID of another kind is refused with a clear message (e.g. "User ID 553326 is not a courier"). Files are named `customer-<User ID>-<date>.xlsx`, `courier-…`, `staff-…`, `shop-user-…`, `shop-<name>-…`; the activity log records the type.
- Code: `src/app/admin/(panel)/exports/account-exports.tsx` (the boxes), `/admin/exports/account?type=…` checks the type. Same database function as before (`admin_account_export`, 0149).
- Tests: e2e `feature-exports.smoke.cjs` 44/44 (adds its own order feedback row); exports-tickets 21/21, export 14/14, users-section 25/25; `npm run check`, `test:db` pass.
- **Owner:** nothing to paste (no migration). Vercel deploys it from GitHub.

## Owner document 19.12, Part 4: Excel exports for every feature — ✅ 0149 applied (check returned true)

- Everything is on **Reports → Excel exports** (Super Admin, two-step login), now grouped like the admin menu: Sales & orders · Users · Products · Shops & marketplace · Delivery · Finance · Staff tools · Support · Reports · Security · System.
- **New exports (27)**: Stalled checkouts, Order feedback, Staff, Couriers, Shops, Shop users, Account approvals, Payouts due, Expiring documents, Categories, Inventory movements, Promotion codes, Advertisements, Product reviews, Product approvals, Applications, Vehicles, Online payments, Permissions, Internal requests, Knowledge base, Fiki conversations, Security events (no IPs), Blocked emails, Terms accepted, Delivery prices, Bank accounts. Each needs that section's permission; dated ones have From / To.
- **One account — everything** (enter a User ID) and **One shop — everything** (choose a shop): one workbook with a sheet per section (profile, orders, items, payments, refunds, wallet, discounts, feedback, reviews, tickets, deliveries & earnings, shop, HR, documents, permissions, sign-ins, devices, activity; for a shop: details, team, products, orders, earnings, payments, promotions, customer feedback, documents, activity).
- Every download is in the activity log (`export_<kind>`, `export_account` with the User ID / shop) and a copy goes to the receipts Telegram group, like the other exports.
- Database: `admin_feature_export(kind, from, to)`, `admin_account_export(member, shop)`, `private.require_any_view`, `admin_log_export` knows the new kinds. Code: `src/lib/admin/feature-exports.ts`, `src/lib/admin/xlsx.ts`, routes `/admin/exports/feature` and `/admin/exports/account`.
- Tests: db `99zzzzzzzzzzzzzzzzzzzz_feature_exports_test.sql`; unit `feature-exports.test.ts`; e2e `feature-exports.smoke.cjs` 34/34 (new); exports-tickets 21/21, export 14/14, export-reset 19/19, payments-export 15/15, partner 57/57, admin, users-section 25/25. `npm run check`, `test:db`, `test:db:bundle` pass. 0149 .txt run twice on a fresh DB: `t`, `t`.
- **Owner:** 0149 pasted into the Supabase SQL Editor; CHECK returned true.
- The owner document 19.12 plan is complete after this.

## Owner document 19.12, Part 3: Shop promotions — ✅ 0148 applied (check returned true)

- **Business app → My products → Promotions** (shop owner; agents can only look): create a promo code for the shop's own products — % or ETB off, all products or one, optional start date, end date (required, at most one year), optional minimum order and maximum uses. Status: Waiting for approval → Live (or Starts later) / Rejected (with Abiye's reason; change and send again) / Ended / Stopped by Abiye. The owner can withdraw a waiting code or end a live one. Each code shows how often it was used and how much discount was given. Amharic included.
- **Admin → Promotions → Shop promotions** (promotions.manage): every shop's codes, waiting ones first, with the shop, discount, dates, uses and commission example. Approve (works at once) or Reject with a reason; a live code can be revoked. The menu shows a badge for codes waiting. The Promotions tab now lists only Abiye's own codes.
- **Money:** the discount comes off the shop's share. Abiye's commission is on the price after the discount (`order_shop_parts.discount_etb`). Example: 1,000 ETB lamp, 15% code → customer pays 850, commission 10% = 85, shop gets 765. Abiye's own codes are still paid by Abiye. The code is priced only in `create_order` (never the browser); only approved codes work, and only on that shop's products. The shop's order card shows "− 150 ETB your promotion"; the admin order page shows "shop's promotion −…".
- A discount without a code is still the product's sale price (My products, approved by Abiye).
- Database: `promotions` + `shop_id`, `review_status`, `review_note`, `submitted_at`, `reviewed_at`, `reviewed_by`; `order_shop_parts.discount_etb`; `merchant_promotions`, `merchant_save_promotion`, `merchant_end_promotion`, `admin_shop_promotions`, `admin_review_shop_promotion`; `apply_promotion`, `create_order`, `merchant_parts`, `admin_order_parts`, `promo_summary` updated. New error codes `promo_code_taken`, `promo_locked`.
- Tests: db `99zzzzzzzzzzzzzzzzzzz_shop_promotions_test.sql` (34 checks); e2e `shop-promotions.smoke.cjs` 16/16 (new). `npm run check`, `test:db`, `test:db:bundle` pass. 0148 .txt run twice on a fresh DB: `t`, `t`.
- **Owner:** paste `supabase/migrations/20261231000148_shop_promotions.sql` into the Supabase SQL Editor (CHECK returns true).
- Next: Part 4 (Excel everywhere).

## Owner document 19.12, Part 2: Users section (no migration)

- **Admin menu → Users** (in this order): Customers · Staff · Couriers · Shops · Shop users · Account approvals · **Payouts due** · **Expiring documents**. Customers, Couriers and Shop users each have their own list with **All / Active / Deactivated / Add new** tabs (`/admin/app-users/customers|couriers|shop-users`).
- **Shops** (`/admin/partners/[id]`): one page with tabs Overview · **Payments** (what is due for the last pay period with the bank account and Pay, unpaid orders, adjustments, past payments) · **Billing** (commission & licences; Billing permission) · **Documents** (licence summary + files; Documents permission). The separate Billing page is gone.
- **Couriers**: account tabs **Earnings & payments** (with Pay when the person has Payouts) and **Documents & HR**. Shop users: **Shop earnings** (links to the shop's Payments tab). Customers: new **Documents** tab (ID document).
- **Payouts due** (`/admin/finance`): only shops and couriers with something due, held, a refund warning or a bank account they changed; "Show everyone" lists all. Open → that account's payments tab.
- **Expiring documents** (`/admin/documents`): next 30/60/90 days, every type, expired first; each row opens its account (person, vehicle, shop Documents tab).
- **Shops & marketplace**: Product approvals · **Marketplace (commission)** (`/admin/marketplace`: default commission, selling on/off, extra stop %) · Applications. **Delivery → Vehicles** (`/admin/vehicles`). Signed-in users is under Security.
- Removed from the menu (old links open the new place): App users, Partner shops, Billing, Shop & courier payments, HR (page kept, unlisted), Documents & vehicles. Export "Shop & courier payments" is now "Payouts (shops & couriers)".
- Tests: e2e `users-section.smoke.cjs` 25/25 (new); partner 57/57, app-users 17/17, documents 11/11, hr-identity 23/23, admin-search 13/13, search-permissions 16/16, marketplace 62/62, customer-admin 33/33, member-id 8/8, courier 99/99, feedback-kb 21/21 (Amharic check now switches customer Amharic on and restores it), wallet 49/49, services 37/37, security 27/27, support-sessions 36/36, internal-tickets 25/25, approval, staff-portal, exports-tickets, instore-clear, mfa, phase7, phone-accounts, profile-activity, promo-send, personal-promo, staff-teams, account, admin pass. `npm run check`, `test:db`, `test:db:bundle` pass.
- **Owner:** nothing to paste (no migration). Vercel deploys it from GitHub.
- Next: Part 3 (shop discounts, Abiye approves), Part 4 (Excel everywhere).

## Owner document 19.12, Part 1: In-store sales removed, KB categories, order feedback — ✅ 0147 applied (check returned true)

- **In-store sales removed** (plan: `docs/PLAN-USERS-RESTRUCTURE.md`): the admin page, its menu entry and the "New sale" form are gone; `admin_create_instore_sale` is no longer callable. Past in-store sales stay in Orders (marked "In store"), Analytics, Sales reports and Excel. A past sale can still be voided from its order page ("In-store sale" box → Void sale). The old `/admin/in-store` link opens Orders.
- **Knowledge base categories:** Admin → Knowledge base → **Categories** (per app): English + Amharic name and order; add, rename (its articles move with it), delete (only when empty; General is kept). Articles choose their category from the list (no free text). The knowledge base pages group by the list's order and show the Amharic name in Amharic. Database: `kb_categories`, and `kb_articles(app, category)` → `kb_categories(app, name_en)` (on update cascade, on delete restrict).
- **Order feedback:** a completed order's page shows "How was your order?" to the customer who placed it: 1–5 stars + comment → **Send**; changeable for 7 days. Staff: Reviews → **Order feedback** (filter by stars, with customer and the shops). Shop: Business app → Sales & pay → **Customer feedback** (its orders, items, stars, comment; no customer name). Product reviews are unchanged. Database: `order_feedback`, `submit_order_feedback`, `admin_order_feedback` (Reviews permission), `merchant_order_feedback`. New error codes `feedback_not_allowed`, `feedback_closed`.
- Tests: db `99zzzzzzzzzzzzzzzzzz_kb_categories_feedback_test.sql` (29 checks), `99zzs_instore_clear_tools_test.sql` updated; e2e `feedback-kb.smoke.cjs` 21/21 (new), instore-clear 10/10, fikir 59/59, reviews 17/17, marketplace 62/62, collect-shop 25/25, partner 57/57, admin, languages 21/21, checkout, staff-portal 9/9, exports-tickets 21/21, storefront pass. `npm run check`, `test:db`, `test:db:bundle` pass. 0147 .txt run twice on a fresh DB: `t`, `t`.
- **Owner:** paste `supabase/migrations/20261231000147_kb_categories_order_feedback.sql` into the Supabase SQL Editor (CHECK returns true).
- Next: Part 2 (Users section), Part 3 (shop promotions), Part 4 (Excel everywhere).

## Old "My account" page retired (no migration)

- `/account` no longer shows the old hub (wallet card + list): signed in → the main page; signed out → sign in. The side menu (☰) is the account menu.
- ← Back on Personal details, Settings, My orders, My discounts, Wallet and Phone notifications returns to the previous page (or Home) — new `BackLink`.
- Sign out is also at the bottom of the side menu. Password changed → Settings (with the "password changed" note). The app-icon shortcut "My orders" opens `/account/orders`; the discount push opens `/account/offers`; sign-in with no page to return to lands on Home.
- Tests: e2e updated (they used `/account` as the signed-in page; now `/account/settings`). collect-shop 25/25, account, customer-admin 33/33, idle-signout, mfa, phase7, phone-accounts, profile-activity, promo-send, security, services 37/37 (also fixed an outdated "Why shop with us" position check from 17 Dec), single-session, staff-portal, wallet, member-id, checkout, languages, exports-tickets, support-sessions, hr-identity, push, storefront, landing, reviews, terms, sms-verification pass. `npm run check` passes.

## Customer menu + "Collect at the seller shop" — ✅ 0146 applied (check returned true)

- **Side menu (signed in):** the header shows the name and User ID (no "View profile"). Rows: Home · Personal details · **My account** (Wallet, My discounts, My orders) · Settings · **Contact** (Help & support, Contact, About us) · Terms & Agreement · Language.
- **Personal details** (`/account/details`): name, phone, email, city (drop-down, with a hint that it is used at checkout), address, User ID, ID document link.
- **Settings** (`/account/settings`, new): theme, notifications, app version, privacy policy, sign out. The old `/account/profile` opens Settings.
- **Collect at the seller shop (migration 0146):** when every item comes from one marketplace shop in the customer's city, checkout offers "Collect at {shop} myself — free, no delivery". No delivery fee and no courier. The customer gets a 4-digit PIN; the shop accepts and packs it in the Business app (the card shows "Customer collects here" with the customer's name and phone), then enters the PIN → completed; the shop earns its share (sale − commission).
- Fix: the order page now shows the pickup shop and PIN to the signed-in customer in the browser that placed the order.
- Tests: db `99zzzzzzzzzzzzzzzzz_collect_shop_test.sql` (17 checks); e2e `collect-shop.smoke.cjs` 23/23; checkout, marketplace 62/62, partner 57/57, courier 99/99, languages 21/21, hr-identity 23/23, exports-tickets 21/21, support-sessions 36/36, wallet 49/49 and others pass. `npm run check`, `test:db`, `test:db:bundle` pass. 0146 .txt run twice on a fresh DB: `t`, `t`.
- **Owner:** paste `supabase/migrations/20261231000146_collect_at_seller_shop.sql` into the Supabase SQL Editor (CHECK returns true).

## Website: logo only, Knowledge base only in the footer, Fiki only as the corner button (no migration)

- The header shows only the logo when one is uploaded; the business name ("Abiye") is no longer repeated next to it. Without a logo, the name still shows.
- Knowledge base links were removed from the top menu and the account menu. It stays in the footer under Information. The "How to pay" help links on checkout and the order page are kept.
- Fiki is now only the floating button at the bottom right, on every shop page (added once in `src/app/(shop)/layout.tsx`). The in-page Fiki cards on Home, About, Contact and the Knowledge base pages were removed.
- e2e updated: landing 31/31, storefront ok, ads 56/56, fikir 59/59. `npm run check` passes.

## Telegram rebuild + Grafana alongside New Relic — ✅ 0145 applied (check returned true)

- **Grafana is back, and is the only source of monitoring alerts in Telegram.** `/api/metrics` returns the same numbers the
  heartbeat sends to New Relic. The Super Admin makes the token in Admin → Notifications → Monitoring (only the fingerprint is
  stored). `abiye_alert` carries title / summary / IDs / details / action / link, so the existing Grafana message template works.
  The website no longer queues `monitoring_alert` (`monitoring_report` keeps only the admin panel's list).
- **New Relic: viewing only.** One dashboard definition builds both files (`dashboard.ts`), and the Grafana alert rules file is
  made from `ALERTS`. Three downloads in the Monitoring panel.
- **Telegram groups:** F. Deliveries (`delivery`: `TELEGRAM_DELIVERY_…`, else `TELEGRAM_OPERATIONS_…`, else Orders) gets the
  operations alerts (shop late, shop cancelled, no courier). E is shown as "Security". Excel files use `TELEGRAM_EXPORTS_…` when set.
  Finance stays on the receipts bot (owner renames the group to "Abiye Finance").
- Tests: `99zzzzzzzzzzzzzzz_grafana_delivery_test.sql`; 0143 / routing tests updated; unit `monitoring.test.ts` (same panels in
  both, Prometheus text, rules file); e2e monitoring 21/21, telegram-feed 24/24, telegram, stock-alerts, documents, marketplace,
  partner, admin.
- Owner:
  1. Ran `20261231000145_grafana_alerts_delivery_group.sql` (check returned true).
  2. Vercel: `TELEGRAM_EXPORTS_BOT_TOKEN` (stock bot) + `TELEGRAM_EXPORTS_CHAT_ID` → Redeploy.
  3. Done 2026-12-19: Excel bot settings added in Vercel; Grafana token in the new scrape job `Abiye_Metrics` (test connection OK);
     Grafana dashboard and alert rules imported; silence removed.
  4. Re-import the New Relic dashboard (optional).
- Open: Security group — keep all admin changes or only critical ones (owner to decide).

## Fix: "ADMIN ACTION: CHANGED order_flow" every minute in Security Alerts — ✅ 0144 applied (check returned true)

- Cause: the order-flow timer (0139) saves its "last run" clock (`last_tick_at`) in website_settings. The audit trigger
  ignored only the delivery monitor's clock (`last_scan_at`, 0088), so each run was logged as an admin change and sent to
  Telegram. Since 0143 the timer runs every minute, so a message arrived every minute.
- Fix: `private.audit_row_change` ignores both clocks. Pending messages of this kind are dropped. Test: `99zzzzzzzzzzzzzz_quiet_tick_test.sql`.
- Owner: ran `20261231000144_quiet_order_flow_tick.sql` in the Supabase SQL Editor; check returned true.

## Next session: Telegram rebuild + Grafana alongside New Relic (planned 2026-12-18)

- Plan, open decisions and the owner's preparation are in `docs/PLAN-TELEGRAM-GRAFANA.md`.
- Same dashboard in both tools; monitoring alerts reach Telegram only from Grafana; event messages stay with Abiye.

## ✅ New Relic live (numbers sent 17 Dec 2026, 20:45)

- Owner: optional next — import the dashboard and add the "website not reporting" alert (docs/NEW_RELIC.md steps 5–6).

## New Relic key diagnostics (no migration)

- The Monitoring panel now says why New Relic is "not set up": the key is missing from this deployment, is a User key (`NRAK-`), an Insert key (`NRII-`), or does not look like a licence key (length shown, never the key). Quotes pasted around the key are now dropped.
- Owner: in Vercel use the **INGEST - LICENSE** key for `NEW_RELIC_LICENSE_KEY` (Production), redeploy, then read the panel line.

## Monitoring moves from Grafana to New Relic; stock and document alerts go to Monitoring (requested 2026-12-17) — ✅ 0143 applied (check returned true)
Part 4 of 4 of the latest request.
- **How it works now:** Supabase calls the website **every minute** (its own scheduler). Each call:
  - runs the order and delivery timers (courier rings, shops not accepting, late deliveries) — so the optional cron-job.org job is no longer needed;
  - sends the numbers to **New Relic** (revenue, payments waiting, deliveries, couriers online, stock, documents, notifications, database size …; totals and IDs only);
  - sends problems to **E. Monitoring**: 🚨 when a problem starts (or new items join it), 🔁 every 4 h while it lasts, ✅ when fixed — with details, what to do and an Open-in-admin link.
- **Alerts in E. Monitoring:** payments / top-ups waiting over an hour, paid orders without a courier (30 min), no courier online, late deliveries, orders locked by wrong PINs, many wrong PINs, **products sold out / low on stock**, **documents expiring / expired**, stuck or failing notifications, a daily job that did not run, suspicious emails, money to give back, accounts waiting for approval, database nearly full. Sign-ins are still not sent (they stay under Security).
- **Admin → Notifications → Telegram groups & alerts → Monitoring (New Relic):** Start / Stop monitoring, last check, New Relic status, active alerts, and **Download the dashboard file** (with your New Relic account ID) for New Relic → Dashboards → Import.
- **Grafana removed:** the `/api/metrics` link, its token and the Grafana files are gone. You can delete the Grafana Cloud stack.
- Step-by-step: `docs/NEW_RELIC.md` (also a "Website not reporting" alert that New Relic sends straight to Telegram).
- **Owner:**
  1. Ran `supabase/migrations/20261231000143_new_relic_monitoring.sql` in the Supabase SQL Editor; the check returned `true`.
  2. New Relic: free account → your name → API keys → copy the **INGEST - LICENSE** key.
  3. Vercel: `NEW_RELIC_LICENSE_KEY` = that key (Sensitive) → Redeploy.
  4. Admin → Notifications → Telegram groups & alerts → **Start monitoring**; within a minute it shows "numbers sent".
  5. Optional: dashboard file → New Relic → Dashboards → Import; "Website not reporting" alert (docs/NEW_RELIC.md, step 6).

## View / Edit for every permission; Operations open Engineering tickets for callers (requested 2026-12-17) — ✅ 0142 applied (check returned true)
Part 3 of 4 of the latest request. Part 4 (Grafana → New Relic) follows.
- **View or Edit for every permission** (Admin → Permissions, both for permission sets and for one person's own permissions):
  - Each permission now has two boxes: **View** (can open and see, cannot change anything) and **Edit** (see and change; Edit includes View).
  - Permissions that only show things (e.g. "See all orders", "Dashboard") have one box.
  - **Everyone keeps exactly what they had**: all existing permissions became Edit.
  - A person with View only sees a blue "View only" note at the top of that section; its forms are greyed out with "View only" instead of Save. The database refuses changes too.
  - An approved access request always gives Edit.
- **Engineering tickets for people who phone in** (Operations):
  - Internal requests → New request → Engineering ticket → tick **A customer, courier or shop phoned about this** → who called, and at least one of: their **User ID**, the **phone** they called from, or the **order number**.
  - The account is found automatically (and must be of the kind chosen). Engineering sees a **Reported by** box on the ticket: type, name, User ID, phone (tap to call), shop and a link to the order.
  - On an order page: **Customer called about a technical issue? Report it to Engineering →** opens the form already filled in with the order.
  - The Telegram message (A. Support) says "Reported by: Courier, User ID 123456, Order ET-… (phoned in)" — never the phone number or name.
- **Owner:**
  1. Ran `supabase/migrations/20261231000142_view_edit_caller_tickets.sql` in the Supabase SQL Editor; the check returned `true`.
  2. Nothing to set in Vercel.

## Staff Telegram groups A–E, Finance messages with shops, visitor "Technical issue" tickets (requested 2026-12-17) — ✅ 0141 applied (every part of the check correct)
Part 2 of 4 of the latest request. Parts 3 (Operations → Engineering tickets for callers; View/Edit for every permission) and 4 (Grafana → New Relic) follow.
- **Five staff groups** (Admin → Notifications → Telegram groups & alerts, each with a **Send test message** button):
  - **A. Support tickets** — every new ticket (customers, couriers, shop users, and visitors' technical issues), replies, ratings, accounts to approve, applications, requests, internal tickets, tickets moved between queues.
  - **B. Orders** — new orders only, once paid (payment verified, paid with balance), with every product, its shop and price; plus problems to act on (shop late or cancelled, no courier accepted) with the customer's and shop's phone. **No order or delivery status changes** (as answered in Q3).
  - **C. Payments (Finance)** — every manual payment waiting for approval: the products (each with its **shop**, and "Shops in this order" when there are several), the **customer's name and phone**, amount, bank reference and receipt. Also resubmitted receipts, receipt files of decisions, top-ups, online payments to check, refunds.
  - **D. Data export** — a copy of every Excel export (the file).
  - **E. Monitoring** — accounts locked after 3 wrong passwords, blocked uploads (virus scan), critical admin changes (permissions, staff accounts, bank accounts, settings, blocked emails, data resets, wallet adjustments…), promotion changes. **No sign-in messages.** People are named by User ID only.
  - Payment alerts are now always sent (the old "payments waiting for approval" switch is gone). Stock and document-expiry alerts are not sent to Telegram for now; they move to New Relic in part 4.
- **Shops after approval:** unchanged — each connected shop gets its own message with only its items and prices. The message now says to **accept the order in the Business app first**, then pack.
- **Visitors (not signed in) can report a technical issue** from Fiki: when Fiki can't help, **Report a technical issue** → name, email or phone (09…/07…) and what happened. It becomes a ticket "Technical issue (visitor)" in L1 with the page they were on. The ticket page shows their name and email/phone so staff can contact them; the Telegram message does not. Limits: 3 per hour per network, 3 per day per email/phone, 3 open per contact. Signed-in customers keep their usual ticket topics.
- **Owner:**
  1. Ran `supabase/migrations/20261231000141_telegram_groups_visitor_ticket.sql` in the Supabase SQL Editor. The first combined check returned `false`; the per-part check run afterwards showed every part correct (groups, visitor function and column, admin feed).
  2. Optional — own bots/groups in Vercel, then redeploy. Until set, the existing bots are used:
     - C. Payments: `TELEGRAM_PAYMENTS_BOT_TOKEN` + `TELEGRAM_PAYMENTS_CHAT_ID` (until then: the receipts bot, else the orders bot)
     - D. Data export: `TELEGRAM_EXPORTS_BOT_TOKEN` + `TELEGRAM_EXPORTS_CHAT_ID` (until then: the receipts bot)
     - E. Monitoring: `TELEGRAM_MONITORING_BOT_TOKEN` + `TELEGRAM_MONITORING_CHAT_ID` (until then: the security bot)
     - A. Support (`TELEGRAM_SUPPORT_…`) and B. Orders (`TELEGRAM_BOT_TOKEN` / `TELEGRAM_ADMIN_CHAT_ID`) stay as they are.
     - `TELEGRAM_DELIVERY_…` and `TELEGRAM_OPERATIONS_…` are no longer used and can be deleted (operations alerts now go to B. Orders).
  3. Admin → Notifications → Telegram groups & alerts: press **Send test message** for each group.

## Couriers need a vehicle to start work; 3 wrong passwords lock an account (requested 2026-12-17) — ✅ 0140 applied (check returned true)
Part 1 of 4 of the latest request.
- **Vehicle needed to start work.** A courier without a vehicle sees "You need a vehicle before you can start work…" instead of the Start work form. The database refuses it too.
  - **Give a vehicle:** Admin → App users → the courier → **Vehicle & documents** → "Give a vehicle". Choose **Give a new bicycle** (no details needed), a vehicle from the register, or **Take the vehicle back**. One vehicle per courier; giving another one swaps it.
  - Motorcycles, cars and three-wheelers are added under **Documents & vehicles → Add vehicle** (a plate is required; a bicycle needs nothing).
  - A vehicle set to **In repair** or **Retired**, or taken back, ends the courier's shift. They get a message "Your shift has ended".
  - Couriers already on duty without a vehicle keep their current shift. Their next start needs a vehicle.
  - The courier's existing vehicle details (bicycle, or a motorcycle/car with a plate) were copied into the register automatically.
  - New permission **Vehicles** (`vehicles.manage`). It is given to every permission set that had Documents or Couriers, and to the Super Admin.
  - The courier tab now has only phone and driving licence; the vehicle comes from the register.
- **3-strike sign-in lock (all accounts: customers, couriers, shop users, staff).**
  - 3 wrong passwords in a row (within 24 hours) lock the account. Even the right password is refused until it is unlocked.
  - A 🔒 alert goes to the **security Telegram group**. It shows the User ID, the kind of account and where (no name, email or phone).
  - **Unlock:** the person uses **Forgot password** (the new password opens the account), or staff with Security rights press **Unlock** under **Admin → Security → Locked accounts** (red count). Both are recorded in the Activity log.
  - Unknown sign-in names are treated the same way (nobody can tell which emails exist), but no alert is sent for them.
  - No alerts for normal sign-ins were added. Removing the remaining sign-in messages is part 2.
- **Owner:**
  1. Ran `supabase/migrations/20261231000140_vehicles_duty_login_lock.sql` in the Supabase SQL Editor; the check returned `true`.
  2. Before each courier's next shift: Admin → App users → the courier → Vehicle & documents → **Give a new bicycle** (or their motorcycle/car).

## New order flow: shops accept, couriers rung one by one, operations alerts (requested 2026-12-17) — ✅ 0139 applied (check returned true)
How a paid order now moves (bank transfer approved by Finance, or online payment confirmed automatically when the amount is right — both take the same path):
1. **Shops get it.** Each shop in the order sees it in the **Business app** as "New — accept it", with the deadline (Telegram shop messages as before). The shop presses **Accept order**, or **Cancel order** — a written reason (5–300 characters) is required, and they confirm.
2. **Not accepted in 6 hours** → one Telegram alert to the **operations team** with the order, the shop(s) (phone, address, items, who accepted) and the **customer's name and phone**.
3. **Shop cancels** → the order is cancelled for the customer with the shop's reason (email + phone notification: "you will be refunded"), stock goes back, and the operations team gets a Telegram alert marked **"refund needed"** (they open a Finance ticket and call the customer — the Operations set can create tickets).
4. **Every shop accepted** → the customer gets "Shop accepted" (phone notification), then couriers **on duty for the order's city are rung one at a time**: free couriers first, then the one idle the longest. The courier app shows the job with a **countdown** and **Accept / Decline**. Declined or no answer in time → the next courier. A ring lasts **5 minutes**; change it (1–30 minutes) and the 6-hour shop deadline (1–72 hours) under **Couriers & delivery → Dispatch → Order timing**.
5. **Nobody accepted** → Telegram alert to the operations team; the job stays open in the courier app for couriers of that city to take, and staff can press **Ring couriers again** on the order (or assign one under Dispatch). It is also tried again automatically later.
6. **A courier accepts** → the customer gets "{courier} will deliver your order". The rest (packing, PIN hand-over, delivery) is as before.
- **Admin order page** (Items tab): per shop "Accepted …" or "Waiting for the shop to accept — by …", the shop's cancel reason, an **Accept for the shop** button (when a shop phoned in), and a **Courier rings** list (who was rung, accepted / declined / no answer). Order stages now include "Shop accepted — being prepared" and "Being prepared — courier assigned" (customer page too).
- **Roles:** everyone with order rights sees all of this. **Engineering** now has order rights (can accept for a shop, ring again, cancel, assign). New permission set **Operations**: sees every order, cannot change orders. Move your operations staff to it under Permissions (the existing Staff set is unchanged).
- **Abiye's own store works like any shop:** once it has a Business app user, its orders follow the same flow (accept, pack; office pickups become "ready for pickup" when packed), with no Abiye fee. Until then, the office flow stays as today.
- **Timers** run whenever someone has the admin, courier or Business app open (checked at most every 15 seconds) and from the daily job. For exact timing when nobody is online, optionally add a free cron-job.org job calling `/api/cron/order-timers` every minute (see below).
- Also fixed: staff going on duty did not get waiting office orders if an older shop-only order was waiting.
- **Owner:**
  1. Ran `supabase/migrations/20261231000139_order_flow_accept_ring.sql` in the Supabase SQL Editor; the check returned `true`.
  2. Optional — operations Telegram group: create a bot and a group, then in Vercel set `TELEGRAM_OPERATIONS_BOT_TOKEN` and `TELEGRAM_OPERATIONS_CHAT_ID` and redeploy. Until then these alerts go to the orders & payments group. Test it under Admin → Notifications → **Operations group**.
  3. Optional — cron-job.org: every minute, `GET https://abiye.site/api/cron/order-timers` with the header `Authorization: Bearer <your CRON_SECRET>`.
  4. Admin → Permissions: put operations staff in **Operations**.
  5. For the Abiye store: Admin → App users → Shop users → add a user and choose **Abiye** as the shop.

## SMS code verification prepared, switched off (requested 2026-12-17) — ✅ 0138 applied (check returned true)
SMS verification is **OFF**. Phone customers still sign in with phone + password, as today. Everything is built and tested, ready for when you have an SMS company:
- **New page:** Admin → Security → **SMS verification** (Super Admin only). It shows the status, last-24-hour numbers, the settings, and the SMS companies (AfroMessage, GeezSMS, Twilio) with their Vercel key names (✓/✗, never the values). **"On" cannot be chosen** until a company's code is connected and its keys are in Vercel.
- **When ON**, phone accounts get a 6-digit SMS code:
  - at **sign-up** (confirms the number; optional automatic approval of verified accounts);
  - at **sign-in**: on a **new device only** (with "Remember this device" for 30 days) or **every sign-in** — your choice. The password is checked first, so a wrong password never sends an SMS;
  - for **forgot password** (instead of "contact us").
- **Test mode:** only listed tester numbers get codes, so you can try it with your own number first.
- **Protection:** codes last 5 minutes, single use, tied to the browser; 5 wrong tries locks the code; limits per number, network and day, plus a daily total to cap the SMS bill. If an SMS cannot be sent, sign-up still creates the account (staff check it, as today); sign-in asks to try again later and never skips the code. If the SMS company is down for long, switch it Off.
- **Account approvals** shows "phone verified by SMS ✓" for numbers that proved themselves.
- Guide: `docs/SMS_VERIFICATION.md`.
- **Owner:** ran `20261231000138_sms_verification.sql` in the Supabase SQL Editor; the check returned `true`.

## Online payment: gaps closed before switching on (requested 2026-12-17) — ✅ 0137 applied (check returned true)
Online payment is still **OFF**. Customers see no change. These are the gaps closed so it works properly in the app and in admin once a provider is connected:
- **Test mode = testers only.** While online payment runs on the provider's test keys, only the customer accounts listed under Admin → Online payment → **Testers** see "Pay online". Everyone else keeps bank transfer, so nobody can get a real order with the provider's public test card. In Live mode every customer sees it. The database checks this again when a payment starts.
- **Staff decide "needs review" payments.** Payments → new tab **Online payments** (red count when something waits). The order's **Payment** tab also shows its online payments. With `payments.verify`, staff choose:
  - **Confirm**: the money arrived; the order is confirmed as paid online, by that staff member. A bank receipt still waiting is closed as "Paid online instead".
  - **Refunded**: the money was returned in the provider's dashboard.

  A note is required, and the decision cannot be changed. A cancelled, expired or already-paid order cannot be confirmed (refund instead). A refunded payment is never applied later.
- **Sales report** (screen and Excel) now has **Paid online** (with count). Online payments are included in **Money in**. There is an **Online** column per day and **Online payments to refund** under cancelled after payment.
- **Customer:** a paid-online order shows "Paid online — your order is confirmed".
- **Excel exports** show "Online payment" as the method.
- **Refund panel:** a hint for online-paid orders (send it back in the provider's dashboard or to the Abiye balance, then record it as "Other" with the provider's reference).
- **Not changed yet:** Telegram messages. They will be adjusted later, as agreed.
- **Owner:** ran `20261231000137_online_payment_gaps.sql` in the Supabase SQL Editor; the check returned `true`.

## Online payment prepared, switched off (requested 2026-12-17) — ✅ 0136 applied (check returned true)
- The website is now **ready for online payment in Ethiopia** (telebirr, CBE Birr, M-Pesa and cards, through a provider such as **Chapa**). It is **OFF**, and customers see **no change**: they still pay by bank transfer.
- **New page:** Admin → Finance → **Online payment**. Only the Super Admin sees it. It shows:
  - the status (OFF);
  - the providers Chapa, telebirr (direct), SantimPay and ArifPay, each with what it accepts and whether its code is connected;
  - which **key names** are set in Vercel (✓/✗; values are never shown);
  - the go-live steps;
  - a list of recent online payments.
- **"On" cannot be chosen** until a provider's code is connected and its keys are in Vercel.
- **How it will work** once connected:
  1. The customer clicks **Pay online** on their order and pays on the provider's page.
  2. Our server then **asks the provider directly** whether the payment went through. It never trusts the browser or the incoming message alone.
  3. The order is confirmed automatically **only if the amount paid equals the order total in the database**. It then follows the same path as a staff "Verify payment": confirmed, notifications, courier/staff assignment.
  4. Anything else (wrong amount, order cancelled or expired meanwhile) is marked **needs review**, and the Payments Telegram group gets "⚠️ ONLINE PAYMENT TO CHECK". The order is not marked paid.
  5. Repeated messages from the provider are ignored safely.
- **To go live later:** see `docs/ONLINE_PAYMENT.md`.
  1. Merchant account with Chapa (trade licence, TIN, business bank account).
  2. A developer connects the code (one file) and tests it with Chapa's test keys.
  3. Put the keys in Vercel.
  4. Set the webhook address in the provider's dashboard.
  5. Switch on in Test mode, then Live.
- **Owner:** ran `20261231000136_online_payment_groundwork.sql` in the Supabase SQL Editor; the check returned `true`.

## Ad priority + close, floating Ask Fiki, Why shop with us moved (requested 2026-12-17) — No SQL needed
- **Ads by priority:** one ad shows at a time. **Priority 1 shows first**; when it ends (its "Show until" date passes, or it is hidden or deleted), priority 2 takes over, and so on. In Admin → Advertisements the "Order" field is now **Priority** (1 = first; a new ad is offered the next free number). Each ad shows a **P1 / P2 …** badge and a status: *Showing first*, *Waiting — #2 in line*, *Hidden*, *Ended* or *Starts …*. Two ads with the same priority get a warning.
- **Visitors can close the ad** (✕ in its corner). Two minutes later the next ad by priority appears by itself; after the last one, priority 1 comes back. This is remembered in the visitor's browser, so reloading the page within the two minutes keeps it closed. When closed, the headline uses the full banner width.
- **Ask Fiki on the main page** is now a small button in the **bottom-right corner** that stays in place while scrolling (no description text). Tapping it opens the chat as a panel in the corner (full width on phones); ✕ brings the button back. Fiki's greeting for visitors no longer mentions tickets.
- **Why shop with us** moved down: it now sits between **Grow with Abiye** and **Visit or contact us**.

## "Ask Fiki" on the main page for visitors (requested 2026-12-17) — No SQL needed
- Visitors who are not signed in now see the **Ask Fiki** card on the home page, right under the top banner (on phones too). It works like on the Knowledge base, Contact and About us pages: general questions answered from the public help articles, no tickets, with "Sign in to ask our team" / "Contact us" when Fiki cannot help.
- Signed-in customers do not see it (they use Help & support). It is hidden while Fiki is switched off.

## Ads on the home page + Fiki for visitors (requested 2026-12-17) — ✅ 0135 applied (check returned true)
- **Advertisements:** new section Admin → **Advertisements** (menu group Products, also in the admin search). Add a **picture (JPG, PNG, WebP, up to 10 MB), an animated GIF (up to 20 MB) or a video with sound (MP4/WebM, up to 50 MB)**, with an optional link (a page here like `/shop`, or another website `https://…`), an order, and optional show-from / show-until dates. Ads can be hidden, edited (also with a new file) and deleted (the file is deleted too).
- Only people with the new permission **"Advertisements" (`ads.manage`)** can do this. The Super Admin has it; give it to others in Permissions.
- **Where it shows:** the right side of the top banner on the home page (the area you marked), for visitors who are not signed in. On phones the ad sits under the Shop now / Sign in buttons. Several ads take turns (pictures and GIFs 7 seconds each, videos play to the end) with dots to switch, and it pauses while the mouse is over it. It is marked "Advertisement".
- **Video sound:** browsers do not allow a video to start by itself with sound, so videos start muted and the visitor taps the 🔈 speaker button to hear it.
- Uploaded files are checked by their real content (not the file name), and a refused file is deleted again.
- **Fiki for visitors who are not signed in:** an "Ask Fiki" card on the **Knowledge base** (and each article), **Contact** and **About us** pages. Fiki answers general questions (about us, shops, delivery, payment …) only from the public help articles. Visitors **cannot create tickets**: when Fiki cannot help, it offers **"Sign in to ask our team"** and **"Contact us"**. Visitor chats are not stored. There is a limit per visitor (10 questions a minute, up to 40 a day). Signed-in customers keep using Help & support as before.
- **Owner:** ran `20261231000135_site_ads.sql` in the Supabase SQL Editor; the check returned `true`.

## The assistant is now "Fiki" (requested 2026-12-17) — ✅ 0134 applied (check returned true)
- Every app now says **Fiki** instead of Fikir: the "Ask Fiki" button, the chat header and greeting, the knowledge base hints, Admin → **Knowledge base & Fiki** (menu, tabs, search), and the permission names (e.g. "Fiki: chat settings").
- In Amharic texts the name is written **ፊኪ**.
- The knowledge base hints now point to the right place ("Ask Fiki in Help & support" / "in Help & requests"). Before, they said the button was at the bottom of the page.
- Migration 0134 renames the saved name "Fikir" to "Fiki" (a different name an admin chose is kept), plus the welcome text and the permission descriptions. Internal names (`fikir_*` tables, `fikir.*` permission keys) are unchanged, so nothing else moves.
- **Owner:** ran `20261231000134_rename_fiki.sql` in the Supabase SQL Editor; the check returned `true`.

## Fikir offers a ticket only when it cannot help (requested 2026-12-17) — No SQL needed
- Applies to the website and the courier and Business apps.
- **No "Create a ticket" button before the first question.** Fikir's job is to fix basic issues with help articles first.
- Asking for a person or a ticket straight away ("I want to talk to a person") gets: "Tell me what the problem is first — I may be able to fix it right away. If I can't, I'll pass it to our team."
- **After an answer**, the choices are *Yes, another question* / *No, that's all* / *That didn't help*. "That didn't help" marks the answer as not helpful (it shows in the Insights statistics) and starts the ticket.
- A ticket is still offered when Fikir finds no answer, after several questions, when the user keeps asking for a person, or when Fikir is off or at its daily limit.
- **The plain ticket form ("Prefer a form? Fill in the ticket yourself") is hidden too** until Fikir could not help, meaning it found no answer or the ticket steps started. In the courier and Business apps the bank-account / staff hint stays visible. With Fikir switched off, the form shows as before.

## "Ask Fikir" button to start the chat (requested 2026-12-17) — No SQL needed
- On the website's **Help & support** and on **Help & requests** in the courier and Abiye Business apps, the chat no longer opens by itself.
- These pages show a short card with an **"Ask {name}"** button. The name comes from Admin → Knowledge base & Fikir → Fikir settings, so naming it "Fiki" shows "Ask Fiki". In Amharic the button reads "{name}ን ይጠይቁ".
- Tapping the button opens the chat, ready to type. The ✕ closes it again, and the conversation is kept if it is reopened. The plain ticket form stays below, as before.

## Women / Men / Kids for products (requested 2026-12-16) — ✅ 0133 applied (check returned true)
- Products can now be **For: Women, Men, Unisex (women and men) or Kids**. Before, there was no Kids option.
- **Website:** the shop, department and category pages have a **For: Everyone / Women / Men / Kids** filter. Women and Men also show Unisex products; Kids shows only kids' products. Product cards show "For kids" and the product page shows "For: Kids". The home page has **Shop for: Women / Men / Kids** under the categories, shown once any product is marked; it opens all products for that group. Amharic texts included.
- **Admin → Products:** the "For" list has Kids.
- **Abiye Business app:** shops can now choose "For" when adding or editing a product (English / Amharic). For a live product the change waits for approval like the other details, and **Admin → Product approvals** shows "For" on new products and in changes.
- **Owner:** ran `20261231000133_product_for_kids.sql` in the Supabase SQL Editor; the check returned `true`.

## No Sign in button in the website top bar; phone top bar fixed (requested 2026-12-16) — No SQL needed
- **Phones:** the EN / አማ switch now sits in the top row next to the basket. Home, Knowledge base, About us and Contact have their own row underneath, so nothing overlaps; the row scrolls sideways only if it does not fit.
- Visitors no longer see the green **Sign in** button in the top bar. They sign in with the **Sign in** / **Create account** buttons on the main page. Pages that need an account (orders, checkout, Help & support) still send them to sign-in.

## Fikir in courier & Business Help & requests, Knowledge base sub-permissions, sticky announcement (requested 2026-12-16) — ✅ 0132 applied (check returned true)
- **Courier and Abiye Business apps:** the floating Fikir button is gone. Fikir now sits on **Help & requests**, the same as Help & support on the website:
  - It answers from the app's own articles and asks "anything else?".
  - If the user keeps asking, or nothing is found, it walks them into a ticket: topic (courier or shop topics), title, how bad it is, details, then a summary to send.
  - The ticket appears in the list right away. The plain "New ticket" form stays below, folded.
- **Knowledge base sub-permissions (migration 0132)**, each assignable in Permissions / per person:
  - `kb.manage`: articles.
  - `fikir.settings`: Fikir settings.
  - `fikir.rules`: synonyms and intents.
  - `fikir.insights`: unanswered questions and insights, without reading chats.
  - `fikir.conversations`: read chats.

  Each tab of Admin → Knowledge base & Fikir shows only with its permission. On the first run, people who had `kb.manage` keep settings and rules, and people who had `fikir.conversations` keep insights. Super Admin gets all of them.
- **Announcement bar** stays at the top together with the header while scrolling. The cart, checkout and order summary cards sit a little lower so they don't slide under it.
- **Owner:** ran `20261231000132_kb_fikir_permissions.sql` in the Supabase SQL Editor; the check returned `true`.

## Website for visitors, Fikir in Help & support, moving announcement, sign-in → home (requested 2026-12-16) — No SQL needed
- **Visitors (not signed in):** no side menu. Home, Knowledge base, About us and Contact are in the top bar. On phones they are a row under the logo that scrolls sideways. The English / አማርኛ switch (while Amharic is on), the basket and a **Sign in** button are there too. "My orders" is no longer shown to visitors. Signed-in customers keep the side menu, as before.
- **Fikir moved into Help & support:** the floating "Ask Fikir" button is gone from the website. Help & support now opens with Fikir:
  - After each answer, Fikir asks "Did that help? Anything else?" with *Yes, another question* / *No, that's all* / *Create a ticket*.
  - "No" (pressed or typed) closes the chat and counts the answer as helpful.
  - After three questions, when no answer is found, or when the customer asks for a person, Fikir creates a ticket. It asks one thing at a time: topic → order (order / payment / delivery need one; wallet / product may skip; the customer can tap a recent order) → title (offers their first question) → how bad it is → details → a summary with *Send ticket*.
  - The ticket carries the chat, gets its priority from the answer, and appears under My tickets.
  - The old form is still one tap away ("Prefer a form? Fill in the ticket yourself"), and is the only option while Fikir is switched off.
  - The courier and Business apps still have the floating Fikir button.
- **Announcement bar:** the text moves from right to left. It pauses when the mouse is on it, and stays still for people who turned off animations on their device.
- **Sign-in always goes to the main page:** password sign-in, phone sign-up and the email-confirm link all land on the home page. The "email confirmed" message now shows there. This applies even when sign-in was asked for by checkout or a product page.
- **Tests:** `fikir` (40 checks: answers, yes/no, typed "no", 3-question hand-off, order-number check, guided ticket with topic / impact / chat, form when off), `storefront`, `landing` (visitor bar, moving text), `services`, `account`, `phone-accounts`, `support-sessions`, `exports-tickets`, `languages`, `checkout`, `terms`, `profile-activity`, `promo-send` and a wider customer batch pass. The e2e helper `loginCustomer` opens the wanted page after signing in.

## Shop & courier application form (requested 2026-12-16) — ✅ 0131 applied by the owner (check returned true)
- **What it does:** the website has a new page **/apply** ("Become a partner / courier"). The landing page's *Sell on Abiye* and *Become a courier* cards now open it (unless the owner set their own link in Admin → Settings → Landing page). People fill in name, phone, optional email, city, and either their business (name, what they sell, trade licence yes/no) or their vehicle (motorbike, car, bicycle, on foot, other; driving licence yes/no), plus an optional message. English and Amharic. They get an application number (AP-1001…). One open application per phone number; spam protection (hidden bot field + limits per IP and phone).
- **One form per card (follow-up):** *Become a courier* opens `/apply?type=courier` — titled "Deliver with Abiye", courier questions only, no shop choice. *Become a partner* opens `/apply?type=shop` — titled "Sell on Abiye", shop questions only. Plain `/apply` still lets people choose; while the shop is switched off every link shows the courier form. No SQL needed.
- **Staff:** new **Admin → Applications** (menu group *Shops & marketplace*, red count of new ones). Shop applications need *Partner shops* rights, courier applications need *Couriers* rights. Tabs Shops / Couriers, filter by status (New, Contacted, Approved, Rejected, All), search by AP number, name, phone, city, business or email, tap-to-call phone, status + staff note, delete. Every change is in the activity log. Approving does not create an account: add the shop under Partner shops or the courier under Couriers & delivery / App users.
- **Telegram:** a new application goes to the **security/admin group** with the AP number, city and details — never the applicant's name or phone (staff open Admin → Applications for those).
- **Owner steps:**
  1. Supabase → SQL Editor: paste `supabase/migrations/20261231000131_partner_applications.sql` (the file sent in chat also has the check query at the end) and Run. The check must return `true`. It is safe to run twice.
  2. Nothing to set in Vercel; the new page goes live with the next deploy.
- **Tests:** `supabase/db-tests/99zzzzx_partner_applications_test.sql` (28 checks: RLS per kind, service-role-only submit, duplicates, review/delete permissions, audit, alert without name/phone), unit tests (`application-schema`, Telegram format), e2e `npm run test:smoke:apply` (18 checks). `npm run check`, `test:db`, `test:db:bundle`, and the landing / services / storefront / telegram-feed / admin-search / languages / search-permissions e2e suites pass.

## Printing service removed (requested 2026-12-16) — ✅ 0130 applied by the owner (check returned true)
- **Owner steps:**
  1. Supabase → SQL Editor: paste `supabase/migrations/20261231000130_remove_printing.sql` (with the check query at the end) and Run. The check must return `true`. It is safe to run twice.
  2. Supabase → Storage → `printing-files` → empty the bucket, then delete it (the database is not allowed to delete storage files itself; the SQL only prints a note).
  3. Vercel → Settings → Environment Variables: delete `TELEGRAM_PRINTING_BOT_TOKEN` and `TELEGRAM_PRINTING_CHAT_ID`, then redeploy. The printing Telegram group and bot can be deleted in Telegram.
  4. Vercel → Cron Jobs: `/api/cron/printing-retention` is gone; the same daily clean-up now runs as `/api/cron/storage-maintenance` (abandoned receipt uploads, old security events, unsent Telegram feed messages).
- **Database (0130, owner chose "delete it from the database"):** drops `printing_jobs`, `printing_files`, `printing_job_history`, `printing_price_rules`, the job-number sequence, the print enums and the 15 printing functions. Printing lines are deleted from past orders; `order_items.printing_job_id` is dropped and `order_item_type` is now `('product')` only. The order, payment, cancel, expiry, report, analytics, dashboard, KPI, export/reset, Telegram, activity and metrics functions are rewritten without printing (`admin_set_telegram_feed` now takes 4 switches; `admin_staff_kpis` has no `printing_completed`). Also removed: `printing.*` permissions, the printing department and its categories, the `printing` settings and service switch, `telegram_feed.printing_requests`, printing ticket topic (old tickets → `other`), ticket priority rules, KPI targets, upload-scan source, the printing KB article, Fikir phrases and synonyms, and the printing passages in the Terms and Privacy texts (default tagline and hero text replaced if still the original). Default role/team descriptions no longer mention printing. The activity log keeps its old printing entries (it is append-only).
- **App:** removed `/printing`, `/printing/jobs/*`, `/admin/printing` (+ prices), the printing cart lines, checkout handling, account section, drawer card, home tiles/buttons, service switch, settings tab, notifications group, emails, push texts, Telegram formats, exports/reports/analytics fields, KPI metric, permissions, error codes (`printing_job_not_found`, `printing_job_not_payable`, `too_many_copies`, `invalid_page_count`, `no_price_rule`) and translations. `pickupStops()` takes only the product shops. Seed/starter no longer create the printing category.
- **Tests:** new `99zzzzw_remove_printing_test.sql`; db tests, unit tests and e2e suites updated (printing-only e2e and db tests deleted). The consistency test now ignores permissions deleted by later migrations and the retired error codes.
- Docs: ARCHITECTURE, DEPLOYMENT, GRAFANA (printing panel removed from the dashboard JSON), GO-LIVE, README.

## Laptop layout like phones + admin-managed landing page (requested 2026-12-16)
- No SQL needed. The new `landing` setting is created the first time it is saved (`saveSettings` now inserts any known settings key that is missing, as public).
- **Laptop = phone layout:** the top bar no longer shows the Cosmetics / Electronics / Printing links on wide screens. It is menu (☰, top left), logo, search, basket, as on phones; departments stay on the home page and printing in the side menu. The header, footer, home, catalog, product page and pending-account notice now use the **full screen width** (no centred 1280px column). Product grids show 5 per row on large screens and 6 on very large ones. The home page shows 12 featured products.
- **Admin → Settings → Landing page** (settings.manage) controls what visitors see before they sign in. Each section can be switched off, and every text has English + Amharic boxes. Empty texts use the built-in wording (`messages/*.json` → `landing`).
  - **Announcement bar:** text and optional link, at the top of every page and for everyone, signed-in customers included.
  - **Numbers:** up to 4, under the headline. Off by default; use only real numbers.
  - **Why shop with us:** the points are still edited on the Homepage tab.
  - **How it works:** up to 4 steps. When none are entered, 3 standard steps are shown.
  - **Sell on Abiye / Deliver with Abiye:** recruitment cards. The links are editable and default to /contact. The sell card is hidden while the shop is switched off.
  - **Customer reviews:** up to 6, with name, text and 1–5 stars. Off by default.
  - **Visit or contact us.**
  - Links accept only a page on the site (`/shop`) or an `https://` address. `javascript:` and `//host` are refused.
- Signed-in customers still see only shopping, plus the announcement bar.
- Code: `src/components/shop/landing.tsx`, `src/app/admin/(panel)/settings/landing.tsx` (+ shared `bilingual.tsx`), schema `landing` in `src/lib/validation/settings.ts`, defaults in `src/lib/catalog/settings.ts`.
- Tests: new `tests/e2e/landing.smoke.cjs` 24/24 (`npm run test:smoke:landing`). It covers the laptop header without department links, the menu at the top left, full width, defaults, admin save, the refused unsafe link, every section, Amharic, signed-in customers, and phones with no sideways scroll. services 44/44 (the home page now has 2 printing links instead of 3, because the header link is gone). storefront, pwa 18/18, account, admin, languages 21/21, fikir 32/32 and marketplace 53/53 pass. check (230 unit tests), test:db and test:db:bundle pass.
- Ideas not built yet (need decisions): a "Become a partner / courier" application form stored for staff, newsletter sign-up, and a countdown for time-limited offers.

## Knowledge base + Fikir assistant; Help page removed (requested 2026-12-16)
- ✅ Owner ran `supabase/migrations/20261231000129_knowledge_base_fikir.sql` in production (check returned true, 2026-12-16).
- **Help removed:** `/help` page and `src/content/help.ts` deleted. The menu, footer, checkout and order pages now link **Knowledge base** (`/kb`, "How do I pay?" → `/kb/paying`). The address `kb` is reserved for departments.
- **Knowledge base** (`kb_articles`, one table, `app` = customer | courier | shop, status draft | published | archived). Customer articles are public (`/kb`, `/kb/[slug]`, also for signed-out visitors). Courier articles are at `/courier/kb` (linked from Profile) and shop articles at `/business/kb` (linked from Shop). Row level security enforces this. Seeded with 31 published articles in English and Amharic: customer 14 (from the old Help page), courier 8, shop 9. They describe only what users see, nothing internal. Articles about a switched-off service (shopping / printing / wallet) are hidden and not answered.
- **Fikir** (`src/lib/fikir/`): a self-contained search engine with no outside AI and no API keys. It does keyword and full-text scoring, typo tolerance, light stemming, Amharic prefixes, synonyms, intents, follow-up context and thresholds, and answers with the best-matching *section* of an article, quoted word for word with a link to it. When several topics fit, it asks which one. When nothing fits well, it says so, suggests related articles and offers a ticket. The ticket is prefilled with the conversation and the user can edit it first. It goes through the existing ticket RPCs (customer `customer_create_ticket`, courier/shop `partner_ticket_create`), with one ticket per chat. The widget (`src/components/fikir/fikir-chat.tsx`) is a floating button for signed-in users in all three apps. It supports minimize/reopen/restart, the chat is kept for the browser tab, and it has 👍/👎 feedback. Rate limits: 20 questions a minute plus a daily limit per person, KB search 30 a minute per IP, and 5 tickets an hour. The search index is cached per server and rebuilt automatically when articles change. A semantic search can be added later through the `Retriever` interface in `engine.ts`.
- **Admin → Support → Knowledge base & Fikir** (`/admin/knowledge-base`) has these tabs:
  - **Articles** per app: draft/published/archived, edit, delete.
  - **Fikir settings**: on/off, name, avatar, welcome, suggested questions, reply templates, thresholds, daily limit, retention days, and Rebuild index.
  - **Synonyms** and **Intents**.
  - **Conversations**, **Unanswered** and **Insights** (most asked questions, answer rate, feedback, articles used, tickets). These three need the new permission `fikir.conversations`.
  - New permissions: `kb.manage` and `fikir.conversations`. Both are given to Super Admin; give them to others under Permissions.
- Retention: the daily `/api/cron/notifications` deletes conversations older than `retention_days` (default 90).
- ⚠️ The owner should review the article texts and their Amharic (written by Claude from the old Help page and the apps).
- Tests: new fikir e2e 32/32, unit `tests/unit/fikir.test.ts` (12), db test `99zzzzv_knowledge_base_fikir_test.sql` (30 checks). Storefront 56/56, services 44/44 and pwa 18/18 were updated for `/kb`. Account 63/63, courier 95/95, partner 55/55, admin 63/63, languages 21/21 and marketplace 53/53 pass. check (230 unit tests), test:db and test:db:bundle pass; the owner SQL file returned t twice on a fresh database at 0128.

## Amharic boxes for the website texts (requested 2026-12-16)
- No SQL needed. Admin → Settings: optional Amharic box next to each English one — business name, tagline, address, opening hours, homepage headline / sub-headline / "Why shop with us" points, About us title and text, terms & conditions and privacy policy. Admin → Manage services: "Message to customers (Amharic)". Empty = the English text is shown in Amharic mode; the box shows empty again when it only holds the English copy (`amOnly`).
- Every admin text the customer sees now has an Amharic box. Still English only: emails and phone notifications.
- Tests: languages e2e 21/21 (Amharic About title shown in Amharic mode; Amharic boxes for terms, privacy, headline), account 63/63, services 45/45; check and test:db pass.

## One Amharic switch for all apps (requested 2026-12-16)
- No SQL needed. Admin → Manage services → **Amharic version**: the three switches (customer website, courier app, Business app) are now one switch, "Amharic version for all apps". Saving sets `languages.customer/courier/shop` together; the apps still read those three values, so nothing else changed. The admin page shows it as on if any of the three was on before.
- Tests: languages e2e 18/18 (one switch turns on and off all apps), services 45/45; check and test:db pass.

## Amharic names back in the admin forms (requested 2026-12-16)
- No SQL needed (the `*_am` columns were kept). Optional **Name (Amharic)** / **Description (Amharic)** boxes next to the English ones: products (Admin → Products → edit / new), categories, departments (Amharic name now optional too) and delivery cities (Couriers & delivery → cities). The category and department lists show the Amharic name under the English one.
- Empty box → the English text is saved there and shown in Amharic mode (`formObject`); the form shows the box empty again when it only holds that English copy (`amOnly()` in `src/lib/admin/result.ts`), so a later English rename is picked up.
- The customer website already shows these names in Amharic mode (`localized()`); Business app shops already had Amharic product name / description.
- Same day, also added: promotions (Title / Description (Amharic)), banners (Title / Subtitle (Amharic)) and bank account payment instructions (Instructions (Amharic)). Still English only in the admin: the website texts under Settings. `amOnly()` now lives in `src/lib/admin/am-only.ts` (usable in client forms).
- Tests: languages e2e 17/17 (staff Amharic product name shows for an Amharic customer; empty box → English), phase7 24/24 (promotion + banner Amharic title saved; empty box = English), personal-promo 24/24, admin 63/63, marketplace 53/53, storefront 56/56; check (218 unit) and test:db pass.

## Amharic switched on by the admin: customer website, courier app, Business app (requested 2026-12-16)
- No SQL needed. Admin → Manage services → **Amharic version**: one switch each for the customer website & app, the courier app and the Business app (setting `languages` in `website_settings`, created on the first save; all off by default). Needs settings.manage.
- Off: the app is English only and shows no switch, even if a phone had Amharic chosen. On: customers get English / አማርኛ in the side menu and on Profile (`src/components/shop/language-switch.tsx`, cookie NEXT_LOCALE, `src/i18n/request.ts`); couriers and shops get the EN / አማ header switch (`appAmharicAllowed()` in `src/lib/i18n/app-lang.ts`).
- Customer texts: `messages/am.json` brought up to date (50 texts added since 2026-11-23 were still English; "ጋሪ" → "ቅርጫት" everywhere). Still English in Amharic mode: emails, phone notifications, and names entered by staff (products, categories, departments, cities — the admin forms have English fields only since 2026-11-23).
- ⚠️ The owner should review the Amharic wording.
- Tests: new languages e2e 12/12; courier 95/95, partner 55/55 (they switch Amharic on first), storefront 56/56, terms 26/26, admin 63/63, services 45/45, account 63/63, checkout 41/41; check and test:db pass.

## Courier app + Business app in English / Amharic (requested 2026-12-16)
- No SQL needed. EN / አማ switch in both app headers (`src/components/app-lang/app-lang.tsx`); the choice is kept on the phone for a year (cookie `abiye_app_lang`, set by `src/lib/i18n/app-lang-actions.ts`). English stays the default.
- One dictionary for both apps: `src/lib/i18n/app-am.ts` (English text → Amharic, ~575 texts). Server pages use `makeT(await getAppLang())`, client components `useT()`. `ActionForm` translates its button, confirm, Edit/Cancel and the action's message, so action messages need only a dictionary entry; the few with names/numbers are translated in the action (`getAppT()`).
- Translated: every courier and Business page and tab, tickets + chat, payment history, fees/statements, phone alerts, ringer, install cards, the Terms page and the must-accept screen (opens in the app language). Not translated: notifications written by the database, product/shop names, browser tab titles, the admin portal and the customer website (English only — the customer `/terms` page starts in English; the note above saying "site language" was wrong).
- `tests/unit/app-lang.test.ts` fails when a text in the two apps has no Amharic entry or a {placeholder} differs (`node tests/unit/app-lang-keys.mjs` lists missing ones).
- ⚠️ The owner should read the Amharic in the apps and send corrections (wording was written by Claude).
- Tests: courier e2e 95/95 and partner 55/55 (new Amharic checks), marketplace 53/53, terms 26/26, support-sessions 36/36, admin 63/63; check, test:db, test:db:bundle pass.

## Terms in Amharic too (requested 2026-12-16)
- No SQL needed. English / አማርኛ switch (`terms-lang.tsx`) on the must-accept screen (text, buttons and notes switch; `terms-gate-view.tsx`), the courier and Business Terms pages, the customer `/terms` page (starts in the site language) and the admin preview (says when the Amharic text is not written yet). The switch shows only when an Amharic text exists.
- Tests: terms e2e 26/26 (Amharic gate and page).

## Terms: no app until accepted, decline signs out, every change asks again (requested 2026-12-16)
- No SQL needed.
- Signed-in customers, couriers and shop users with terms to accept see **only** the Terms & Agreement page: the layout renders the gate instead of the app (no menu, no pages). `getPendingTerms()` in `terms-gate.tsx`.
- **Accept and continue** (tick first) opens the app. **Decline and sign out** signs them out (customers: `signOutCustomer`; couriers and shops: `signOut`, which also ends duty).
- Every publish in Admin → Terms & agreements is a **new version** (correction option removed; action always sends `p_new_version = true`). People who accepted an earlier version see "The terms have changed …".
- Tests: terms e2e 23/23 (decline, gate replaces the app, changed terms asked again); storefront 56/56, support-sessions 36/36.

## Departments managed in the admin (requested 2026-12-16)
- ✅ Owner ran `20261231000128_departments.sql` in production (check true, 2026-12-16).
- Migration `20261231000128_departments.sql`:
  - New table `public.departments` (key = web address, English/Amharic name and short text, order, visible, `sells_products`). Cosmetics, Electronics and Printing (the printing service, `sells_products = false`) are seeded from the old fixed list.
  - `categories.department` is now text with FK `categories_department_fkey` (delete/key change restricted); enum `public.department` dropped.
  - Constraint `departments_key_free`: a key cannot be an existing shop page (cart, shop, terms, …). Trigger `departments_guard`: key and kind never change.
  - RLS: everyone reads; `categories.manage` adds / changes / deletes product departments (not Printing).
  - `categories_public_read` now also needs `private.department_visible(department)`: a hidden department hides its categories, and so its products, from the shop.
- UI:
  - Admin → Categories has tabs **Categories | Departments**. Departments: add (web address, names, short text, order, visible), edit, hide, delete when empty. The category form's Department list comes from the table. Added to the top search.
  - Shop: `/cosmetics` and `/electronics` pages replaced by one `(shop)/[department]` page (404 for unknown or hidden). Menu, home tiles, About page and sitemap list departments from the table. New departments use the brand colour and a bag icon.
  - Admin and Business product forms group categories by department from the table.
  - `supabase/starter.sql` no longer casts to the dropped type.
- Tests: new `99zzzzu_departments_test.sql` (20 checks); new e2e `departments.smoke.cjs` 14/14; storefront 56/56, admin 63/63, marketplace 53/53, admin-search 13/13, checkout 41/41, services 45/45, reviews 17/17.

## Staff pick the shop for new products; Terms & Agreement per app; chat screenshots; rules text removed (requested 2026-12-16)
- ✅ Owner ran `20261231000127_shop_products_terms_chat_images.sql` in production (check true, 2026-12-16).
- Migration `20261231000127_shop_products_terms_chat_images.sql`:
  - **Shop pick:** `products_admin_insert` allows a partner shop only with `products.approve` and an active (non-house) shop; `insert (shop_id)` granted. `product_images_admin_write` also lets the creator add photos to that product for 24 hours. After that only the shop changes it (Business app) and staff approve.
  - **Terms:** tables `app_terms` (app customer | courier | shop, versions, en/am title and text; public read) and `terms_acceptances` (user, app, version, date; own rows or Super Admin). Functions `terms_to_accept`, `accept_terms` (current version only), `admin_publish_terms` (Super Admin; new version or correction), `admin_terms_acceptances`.
  - **Chat screenshots:** private bucket `ticket-images` (JPEG/PNG, 4 MB). `support_ticket_messages.image_path`; a message may be just a screenshot. `customer_reply_ticket`, `partner_ticket_reply` and `admin_update_ticket` take `p_image` (path must be `<ticket>/<uuid>.jpg|png`, uploaded, and not used before). The 3 chat RPCs return `image`. `orphan_ticket_images()` (service role) is used by Clear tickets.
- UI:
  - New product: **Shop** select (Abiye shop or a partner shop; shown with Products: approve). A partner product goes live, and its photos can be added for 24 h.
  - Super Admin **Terms & agreements** (`/admin/terms`, System group, Super Admin only like Excel exports): one tab per app, publish a new version or correct the current one, count of acceptances.
  - Gates: customers (signed in), couriers and shop users see a full-screen Terms & Agreement and must tick + accept. A new version asks again. Pages `/courier/terms`, `/business/terms`; `/terms` shows the published customer terms.
  - Chat (staff, customer, courier, shop): screenshot button / paste, preview, image in the bubble (1-hour signed link). Uploaded by the server after access checks and rate limits; content checked. `serverActions.bodySizeLimit` 4.5 MB.
  - Rules and money text removed from the courier and Business apps (earnings rules, commission paragraphs, licence sentences, wallet explanation trimmed); earnings show "Next payment …" with a link to the Terms & Agreement.
- Renames (owner approved the list, 2026-12-16; no SQL needed):
  - Courier: Deliveries → **Jobs**; Open deliveries for your cities → **Available jobs**; Delivered in the last 24 hours → **Done today**; Go on duty / My cities → **Start work / My work areas**; Earnings → **My pay**; Payments received / Payment history → **Payouts**; Help & tickets → **Help & requests**; Bank account for payments → **Payout bank account**.
  - Business: Products → **My products**; Courier on the way → **Courier coming**; At the shop — waiting for the customer → **Ready for pickup**; Earnings → **Sales & pay**; Orders and sales → **Sales**; Payments received / Payment history → **Payouts**; My shop → **Shop settings**; Team / Request a new agent → **Staff / Add a staff member**; Billing → **Fees**; Users and licences → **Staff accounts**; Monthly statements → **Statements**; Help & tickets → **Help & requests**.
  - Customer (en + am, help pages, emails): Support & feedback → **Help & support**; Terms & conditions → **Terms & Agreement**; My offers → **My discounts**; My balance → **Wallet**.
  - Admin pages keep their names.
  - Tests after the renames: terms 19/19, marketplace 53/53, wallet 49/49, support-sessions 36/36, personal-promo 24/24, promo-send 7/7, services 45/45 (now 6 services), shop-telegram 17/17, storefront 56/56, courier 91/91, partner 51/51.
- Tests: new `99zzzzt_shop_products_terms_chat_test.sql` (27 checks), `99zzzzs` updated; new e2e `terms.smoke.cjs` 19/19; support-sessions 36/36 (+screenshot), marketplace 53/53, exports-tickets 20/20, internal-tickets 22/22, hr-identity 23/23, admin-search 13/13, admin 63/63, storefront 56/56, app-users 17/17, ticket-queues 17/17, courier 91/91, partner 51/51.

## Staff edit only Abiye shop products; Excel only on Excel exports (requested 2026-12-16)
- ✅ Owner ran `20261231000126_products_abiye_only_edit.sql` in production (check true, 2026-12-16).
- Migration `20261231000126_products_abiye_only_edit.sql`:
  - `products_admin_insert` / `_update` / `_delete` and `product_images_admin_write` need `products.manage` **and** a house-shop product. Who has the permission is unchanged.
  - Storage `product images: admin write/update/delete` only under `products/…` (shops keep `shops/<shop>/…`).
  - `admin_adjust_stock` refuses partner products (new error `product_house_only`, in errors.ts, both messages files and `ADMIN_MESSAGES`).
- UI: a partner product's admin page is view only (details + photos, note: the shop changes it in the Business app, changes come to Product approvals); Products list marks partner products "view only". Server actions (`saveProduct`, `setProductStatus`, `deleteProduct`, image actions) refuse partner products too.
- Excel: every download is now only on **Excel exports** (Super Admin). Removed from Orders, Payments, Finance, Couriers (Excel tab), Partner shops (Excel tab), Wallet, Staff performance, Promotions, Support, Signed-in users, Activity log, Notifications, Sales reports, Export & reset (links to Excel exports → Everything). Excel exports gained **Partner shop orders** (per shop), **Sales report** (daily closing / monthly statement) and a courier picker on Courier orders. Clearing the Activity log / notifications still needs the export first (the clear forms point to Excel exports).
- Tests: new `99zzzzs_products_abiye_only_test.sql` (11 checks), `30_printing_outbox` storage check updated; e2e updated to download from Excel exports: export 14/14, exports-tickets 20/20, kpi 6/6, instore-clear 12/12, marketplace 53/53 (+2 view-only checks), partner 51/51, wallet 49/49, personal-promo 24/24, payments-export 15/15, support-sessions 33/33, profile-activity 24/24, reports 15/15, export-reset 19/19, admin-search 13/13, admin, storefront, courier 91/91; unit 215.

## Every product belongs to a shop; menu groups; search everything from the top bar (requested 2026-12-16)
- ✅ Owner ran `20261231000125_products_house_shop.sql` in production (check true, 2026-12-16).
- Migration `20261231000125_products_house_shop.sql`:
  - `partner_shops.is_house`: one house shop **"Abiye"** (Abiye's own store; `zone_id` may be null only for it). Constraint `partner_shops_house_check` (never sells on the marketplace, no pickup point, no commission); unique index `partner_shops_one_house`; triggers: cannot be deleted / un-housed (`partner_shops_house_guard`), no shop users (`partner_staff_not_house`).
  - `products.shop_id` NOT NULL, default `private.house_shop_id()`; every product that had no shop moved to the house shop. `public.house_shop_id()` (anon) for the shop front.
  - Everything that meant "no shop = Abiye's own" now means "the house shop": `create_order` (no shop part / commission for own products), stock alerts and counts (`alert_details`, `stock_level_changed`, `admin_low_stock_count`, `admin_dashboard_stats`, `admin_analytics`, `metrics_snapshot`), `products_review_guard`, `order_items_marketplace_guard`, `admin_review_product`, `order_has_own_items`; house shop not in `admin_finance_overview`. Policies `products_public_read` / `product_images_public_read` / `*_shop_read` rewritten.
- UI: Products list has a **Shop** column + shop filter; product page shows its shop; new admin products go to the Abiye shop. Cart treats house products as Abiye's own (no extra pickup stop). Inventory = house-shop products. Documents → Partner shops tab hides the house shop.
- Menu: groups now Sales & orders · Products · **Shops & marketplace** (Partner shops, Product approvals, Billing) · Delivery · Finance (+ Wallet) · Customers & app users · **Staff & HR** · Support · Reports · Security · System. Group headings fold (remembered per browser; the open page's group stays open; folded groups show their waiting count).
- Top-bar search for everyone → `/admin/search`: pages & features (`src/lib/admin/search-index.ts`, permission-filtered; Excel exports Super Admin only), orders, products (with shop), customers, couriers, shop users, staff, partner shops, tickets, User ID — each only with its permission.
- Tests: new `99zzzzr_house_shop_test.sql` (15 checks), `99zzzzf` updated; unit `admin-search-index.test.ts` (+5), admin-menu (+1); new e2e `admin-search.smoke.cjs` 13/13; checkout, marketplace 51/51, storefront, stock-alerts 14/14, reviews 17/17, instore-clear 11/11, reports 14/14, metrics 13/13, partner 50/50, app-users 17/17, documents 11/11, hr-identity 23/23, admin, courier 91/91; unit 215.

## HR and Finance tickets stay in their queue until someone takes them (requested 2026-12-16)
- ✅ Owner ran `20261231000124_hr_finance_manual_pickup.sql` in production (check true, 2026-12-16).
- Migration `20261231000124_hr_finance_manual_pickup.sql`: `private.auto_assign_ticket` never assigns level 4 / 5 (HR / Finance); `private.assign_waiting_tickets` sweeps levels 1–3 only. L1–L3 unchanged (available member idle the longest).
- UI: ticket page "Waiting in the queue" panel with **Take this ticket** for unassigned HR / Finance tickets (the assignee list still works). Top-bar "Available for tickets" switch only covers L1–L3 (HR / Finance-only members just see their open-ticket count). Queue and Queue members descriptions updated.
- Tests: `99zzzzo_hr_finance_identity_test.sql` (+2 checks: stays in the queue with a member available; member takes it); e2e hr-identity 23/23 (+2), ticket-queues 17/17, internal-tickets 22/22, support-sessions 32/32, exports-tickets 19/19, partner 50/50, courier 91/91; unit 209.

## Couriers and shops get their own, limited permission list (requested 2026-12-16)
- ✅ Owner ran `20261231000123_external_permissions.sql` in production (check true, 2026-12-16).
- Migration `20261231000123_external_permissions.sql`:
  - `admin_permissions.audience` / `admin_roles.audience` = `staff` | `courier` | `shop`. `deliveries.own` = courier, `partner.own` = shop; sets Courier = courier, Partner shop = shop. Only those two built-in sets are external (constraint `admin_roles_external_builtin`); new permission sets are staff sets.
  - Trigger `private.permission_audience_check` on `role_permissions` / `profile_permissions`: a permission only goes to a set or person of the same audience (Super Admin keeps everything). New error `permission_audience`.
  - `admin_set_staff_role`: nobody moves between staff sets and the Courier / Partner shop set. Existing mixed grants removed.
- UI (Permissions): "Per person" is now **Staff** (staff only, staff sets only); new tab **Couriers & shops** (each courier / shop user: fixed set, only courier or shop permissions, and for shop users "Make owner" / "Give product rights" when the admin has `partners.manage`). Permission sets: Staff sets, then "Courier & shop sets" with only their own permissions; "New permission set (staff)". Who has what: staff permissions first, then courier / shop ones marked external.
- Tests: new `99zzzzq_external_permissions_test.sql` (14 checks); e2e app-users 17/17 (+3 checks), search-permissions 13/13, staff-teams 12/12, admin, internal-tickets 22/22, partner 50/50, hr-identity 21/21, mfa 16/16, courier 91/91; unit 209.

## HR permission, HR details + document upload on every person, start / end dates (requested 2026-12-16)
- ✅ Owner ran `20261231000122_hr_permission_dates.sql` in production (check true, 2026-12-16).
- Migration `20261231000122_hr_permission_dates.sql`:
  - New permission **`hr.manage`** ("HR: personal details, ID numbers and documents of staff, couriers and shop users"), given to Super Admin only (add it to other roles under Permissions).
  - HR details (`staff_hr`) and person documents are readable / savable only with `hr.manage` — no self-read, and `staff.manage` / `app_users.manage` / `documents.manage` alone no longer reach them. Storage `staff/…` files need `hr.manage`; shop and vehicle documents still need `documents.manage`. `admin_app_user` returns `hr` only with `hr.manage` (`can_hr`).
  - Dates: `staff_hr.end_date` / `end_reason` (start date already existed); `shop_legal.start_date` / `end_date` / `end_reason`; end before start → `invalid_request`. `private.person_left` / `shop_left`: people and shops that have left get no expiry items, and their open HR tickets resolve themselves.
  - `admin_expiring`: person items need `hr.manage`, the rest `documents.manage`.
- UI: new `PersonHr` (HR details form + Documents upload side by side) on Staff → HR details & documents (`/admin/staff/[id]`) and App users → **HR details & documents** tab (couriers, shop owners, agents). Start date, End date + reason for leaving; "Left" banner. New **HR (people & documents)** page `/admin/hr` (Staff / Couriers / Shop owners & agents / Left; start, end, ID + expiry, missing ID, document count). Shop "Business licence & owner": Partner since, End date, reason. Documents & vehicles: Employees tab removed (now on HR); old employee document links redirect.
- Tests: new `99zzzzp_hr_permission_test.sql` (16 checks); `99zzzh`, `99zzzz` updated; e2e hr-identity 21/21, courier 91/91, partner 50/50, documents 11/11, app-users 14/14, staff-teams 12/12, admin, customer-admin 33/33, member-id 8/8, search-permissions 13/13, mfa 16/16, ticket-queues 17/17, internal-tickets 22/22, exports-tickets 19/19, support-sessions 32/32; unit 209.

## HR and Finance queues, identity details and documents, automatic HR tickets for expiring documents (requested 2026-12-15)
- ✅ Owner ran `20261231000121_hr_finance_queues_identity.sql` in production (check true, 2026-12-15).
- Migration `20261231000121_hr_finance_queues_identity.sql`:
  - Queues 4 = **HR** (`queue.hr`) and 5 = **Finance** (`queue.finance`; given to Super Admin and every role with `finance.payouts`). Only holders of that permission see / work them (`support.view` does not). `private.queue_name` / `queue_permission`; level checks 1–5 in `support_tickets`, `ticket_queue_members`, `ticket_readable` / `ticket_writable` / `profile_ticket_writable`, `admin_ticket_counts` (l1–l5), `admin_ticket_move` (any queue; note "Moved from L1 to Finance"; audit `ticket_moved` for HR / Finance), `assign_waiting_tickets` 1..5; `admin_ticket_queue`, `admin_queue_member_set`, `admin_queue_members`, `admin_ticket` patched in place (exact text edits, re-runnable).
  - Automatic tickets: `support_tickets.user_id` may be null only for `source = 'system'`; new `about_profile` / `about_shop`, category `documents`. Staff messages on them stay internal and they never wait for a requester. `admin_ticket` returns `about`.
  - Identity: `staff_hr` + `fayda_expiry`, `passport_expiry`, `date_of_birth`, `nationality`; `admin_save_staff_hr` needs a Fayda or passport number (new error `id_number_required`). Same form for staff, couriers and shop owners / agents (App users → HR details). Couriers' driving licence stays on the courier (licence number + expiry).
  - Shops: `public.shop_legal` (trade name, business licence number / issued / expiry, TIN, owner's name, phone, ID type / number / expiry, date of birth, address; RLS: `partners.manage` or `documents.manage` read), `admin_save_shop_legal` (`partners.manage`, logged without values). `documents.shop_id` (path `shop/<shop>/<file>`), kinds `business_licence`, `tin_certificate`, `trade_registration`, `owner_id`.
  - `private.expiring_items` adds Fayda / passport (HR details), shop licence, shop owner's ID and shop documents. `private.expiry_ticket_scan()` (run by the delivery monitor, and once by the migration): one HR ticket per item and expiry date within 30 days / expired (`private.expiry_tickets`), subject "Expiring: / Expired: <document> — <person or shop>", description says what, whose (role, User ID) and when; expired = P2, else P3; given to an available HR member. Renewed (new date) or removed → the ticket resolves itself.
  - Customers: Manage services → **Customer ID (Fayda / passport)**, saved as `services.customer_id = false` (OFF). `private.customer_identity`; `customer_identity()`, `customer_save_identity()` (refused while off; customers only), `admin_customer_identity()` (`customers.view`).
- UI: `src/lib/tickets/queues.ts` (names, permissions, escalation vs transfer). Ticket queues get HR / Finance tabs; Queue members HR / Finance buttons; move form "Transfer to HR / Finance" (short note, no escalation template); ticket page shows "About" + documents link for automatic tickets. HR form: Fayda / passport expiry, date of birth, nationality. Partner shop page: "Business licence & owner" panel + Documents link; Documents & vehicles: "Partner shops" tab and `/admin/documents/shops/[id]` (upload shop documents). Customer: `/account/identity` + Profile row only while the switch is on; staff see the ID on the customer page. Telegram "TICKET MOVED: L1 → Finance".
- Tests: new `99zzzzo_hr_finance_identity_test.sql` (46 checks), `99zzzz_app_users_test.sql` updated; new e2e `hr-identity.smoke.cjs` (16/16); ticket-queues 17/17, support-sessions 32/32, internal-tickets 22/22, exports-tickets 19/19, partner 50/50, courier 91/91; unit 209.

## Ticket template + customer tickets work like courier / shop tickets (requested 2026-12-15)
- ✅ Owner ran `20261231000120_customer_ticket_chat.sql` in production (check true, 2026-12-15).
- Migration `20261231000120_customer_ticket_chat.sql`: `customer_ticket_chat(id, after)` (same live chat as couriers / shops; marks read = clears the red dot); `customer_reply_ticket` 60/h, marks read, Telegram `support_reply` only while nobody holds the ticket; `admin_ticket_chat` shows the customer's name; `partner_ticket` adds priority / impact / source / shop.
- UI: `src/components/tickets/ticket-template.tsx` — the same ticket template on every side: number, priority (P1–P4), status, from (Customer / Courier / Shop + name, shop, User ID for staff), affected service / topic (+ request), order, how bad, queue / assignee (staff), opened, title, description. The chat is below it (`TicketChat`, now with optional opening bubble and translatable texts). Admin ticket page uses the chat for customer tickets too (old message box removed; panel "Status & assignee" stays). Customer `/support/[id]` = template + `CustomerTicketChat` (English / Amharic) + rating. Customer new ticket now always asks for a short title (like couriers / shops).
- Tests: new `99zzzzn_customer_ticket_chat_test.sql`; e2e support-sessions (template, live chat both ways), exports-tickets updated; courier, partner, ticket-queues pass.

## Ticket priority P1–P4, reminders + 72 h close, red dot instead of reply notifications, escalation template (requested 2026-12-15)
- ✅ Owner ran `20261230000119_ticket_priority_reminders.sql` in production (check true, 2026-12-15). Optional: Super Admin reviews Ticket queues → Priority rules.
- Migration `20261230000119_ticket_priority_reminders.sql`:
  - **Red dot only**: `ticket_notify` does nothing now — no courier notification, no shop / customer email for answers (old ticket notifications deleted). `private.ticket_reads.profile_id` now references `auth.users` so customers have read marks too: `customer_ticket_unread()` (total + per ticket), `customer_ticket_seen(id)`.
  - **Courier notifications**: `courier_delete_notification(id)`, `courier_clear_notifications()` (own rows only).
  - **Waiting for the requester**: `support_tickets.waiting_since` + `reminders_sent` (trigger `support_tickets_defaults`; a new staff answer restarts the clock, trigger `support_ticket_messages_waiting_reset`). `close_stale_tickets()` now posts an automatic reminder in the chat after 24 h and 48 h ("do you still need help? … closes in about N hours") and closes after 72 h without an answer (was 48 h). Runs from the daily cron, the support / queue pages, and any staff heartbeat at most every 10 min (`private.job_marks`).
  - **Priority**: `support_tickets.impact` (critical = can't access, high = serious, other = something else, info = a question), `priority` 1–4, `priority_set_by`. Rules table `private.ticket_priority_rules` (scope support / internal × topic × impact → P1–P4; defaults P1/P2/P3/P4, money topics "something else" = P2). New tickets get the rule's priority (bank change = high); the requester's choice is applied with `ticket_set_impact` (own ticket, first 15 min, not after staff changed it). Staff: `admin_ticket_set_priority` (internal note + audit). Super Admin (queue.manage): `admin_priority_rules`, `admin_set_priority_rule`. `admin_ticket_queue` returns `priority`/`impact` and sorts open tickets P1 first; `assign_waiting_tickets` gives out P1 first; `partner_tickets()` adds `priority`.
  - **Internal tickets**: `internal_tickets.impact` + `priority_set_by`; the requester's urgency goes through the internal rules (stored urgent/high/normal/low = P1–P4); `admin_internal_ticket_set_priority` (Engineering on engineering tickets, Super Admin on all).
  - **Escalation template** for Engineering ("Escalation from support": ticket/order number, affected service, troubleshooting already done, what is expected from Engineering).
- UI:
  - Courier notifications: swipe left (touch) or bin button deletes one, "Clear all" (with confirm). Ticket answers no longer appear there.
  - Red dots: courier bottom tab Profile, Business tab "My shop", customer menu icon + Support row (count) + each answered ticket in /support; opening the ticket clears it. Customer waiting tickets show the reminder / 72 h note.
  - "How bad is it?" on the customer, courier and shop new-ticket forms. Priority badges (P1 red, P2 orange) in the queues (new first column), admin ticket page (+ "Priority" panel to change it), courier / shop ticket lists, customer ticket list. New page Ticket queues → **Priority rules** (`/admin/queues/priorities`, queue.manage).
  - Moving a ticket UP a level uses the escalation template (required "Troubleshooting already done" + "What is expected / why escalate", optional steps), saved as the internal "Moved from L1 to L2: ESCALATION …" note; moving down keeps a short note.
  - Internal tickets: priority shown as P1–P4 everywhere, "How bad is it?" choice on the new-request form, "Priority" panel to change it.
- Tests: new `99zzzzm_ticket_priority_test.sql`; updated `99zzw` (24 h / 48 h reminders, 72 h close), `99zzv`, `99zzzzi`, `99zzzzl` (no emails / notifications for answers). e2e: courier (swipe / bin delete, red dot, escalation template, P2), support-sessions (impact P4, red dot cleared), ticket-queues (rules page, change priority → listed first), internal-tickets, partner, marketplace, exports-tickets, staff-duty all pass.

## One chat per courier / shop ticket (requested 2026-12-15)
- ✅ Owner ran `20261229000118_ticket_chat.sql` in production (check true, 2026-12-15).
- Migration `20261229000118_ticket_chat.sql`:
  - `private.ticket_reads` (last message id read, per ticket + person); `private.ticket_unread`, `ticket_mark_read`.
  - `ticket_notify` for couriers / shops: ONE courier notification per ticket (`courier_notifications.ticket_id`, updated "n new messages" while unread); shop: ONE email until the chat is read. Customers unchanged (email per answer).
  - `partner_ticket_chat(id, after)` (new messages + status + handler "Abiye · first name"; marks read), `partner_ticket_unread()`, `partner_tickets()` + `unread`; `partner_ticket_reply` marks read, allows 60/h, and the support Telegram group gets the message only while nobody holds the ticket.
  - `admin_ticket_chat(id, after)` (with internal notes). `my_ticket_queue().latest` also = newest message from the requester on a ticket I hold (`kind` assigned | message) → the 0117 ringer says "New message on your ticket".
- UI: `src/components/tickets/ticket-chat.tsx` (bubbles, checks every 5 s, Enter to send, staff internal-note switch) on courier `/courier/requests/[id]`, Business `/business/requests/[id]` and admin ticket page for courier / shop tickets (there the old message box is replaced; panel "Status & assignee" stays). Unread badges on the ticket lists and "Help & tickets" links; courier notification "Open chat".
- Tests: new `99zzzzl_ticket_chat_test.sql`; e2e `courier.smoke.cjs` chat steps (staff ↔ courier, one notification, internal note hidden, live update).

## Sound alert when a ticket is assigned (requested 2026-12-15)
- ✅ Owner ran `20261228000117_ticket_assigned_alert.sql` in production (check true, 2026-12-15).
- Migration `20261228000117_ticket_assigned_alert.sql`: `support_tickets.assigned_at` + `assigned_by` (trigger `support_tickets_assigned_at`, any assignment: automatic, moved, by a colleague). `my_ticket_queue()` adds `now` and `latest` (newest open ticket assigned to me, not ones I took myself).
- UI: `src/components/admin/ticket-ringer.tsx` in the admin layout for anyone who can be given tickets: checks every 15 s (also in background tabs), plays a built-in two-tone chime every 4 s for up to 2 min, blinks the tab title and shows a banner (ticket number, level, subject) until the ticket is opened or the banner closed. "Seen" is remembered per person in the browser; first visit = nothing old rings. Browsers allow sound only after the page has been clicked once (after sign-in this is always the case).
- Tests: `99zzzzk_queue_assign_test.sql` (assigned_at/by, latest, self-pickup no ring); e2e `ticket-queues.smoke.cjs` (banner + ring, opening stops it).

## Queue members, "Available for tickets", longest-idle assignment (requested 2026-12-15)
- ✅ Owner ran `20261227000116_queue_members_availability.sql` in production (check true, 2026-12-15). Next: Super Admin reviews Ticket queues → Queue members (L1 seeded from the support staff who were auto-assigned before; add L2 engineers and L3 people).
- Migration `20261227000116_queue_members_availability.sql`:
  - Permission `queue.manage` (Super Admin): add / remove people to L1 / L2 / L3 (`private.ticket_queue_members`) with `admin_queue_member_set`, list with `admin_queue_members`. Only levels the person can work (L1: support.manage or queue.level_one; L2: queue.level_two; L3: queue.level_three) — `queue_no_access`.
  - `private.ticket_agents`: per person `available`, `available_since`, `last_ticket_at`. `staff_set_ticket_available(on)` (members only — `queue_not_member`): on = also on duty + waiting tickets given out; any way of going off duty (button, sign-out, 3 h idle, PIN lock-out, manager) turns it off (trigger `profiles_duty_off_tickets`). `my_ticket_queue()` for the header.
  - Assignment (`private.pick_queue_agent(level)`): available member of the ticket's level, on duty, active in the last 3 h, still has the level permission, ordered by idle time = `greatest(available_since, last_ticket_at)` (longest idle first). Used for every new ticket (customer / courier / shop, existing insert trigger), tickets moved to another level, unassigned (never back to the person who let it go) or reopened without an owner (`support_tickets_requeue_assign`). Nobody available → waits; given out oldest first when someone becomes available, is added to a queue, or on any staff heartbeat.
  - Replaces 0093's ticket rule (any on-duty support.manage employee, fewest open). Orders unchanged. At migration time the people who got tickets automatically before become L1 members; those on duty are available.
  - `admin_ticket_queue` gets views `mine` and `waiting`.
- UI: header switch "L1 tickets: Available / Not available" (+ red count of my open tickets → Assigned to me) for queue members; Ticket queues tabs All open / Assigned to me / Waiting for an agent / Resolved; Ticket queues → Queue members (`/admin/queues/members`, queue.manage): add/remove per level, status, idle since, open tickets. On duty text now says orders only.
- Tests: new `99zzzzk_queue_assign_test.sql`, `99zzzw_staff_duty_test.sql` updated; new e2e `ticket-queues.smoke.cjs`; courier, marketplace, staff-duty, support e2e pass.

## Ticket queues L1/L2/L3, shop licences + Billing, product IDs (requested 2026-12-15)
- ✅ Owner ran `20261225000114_ticket_queues.sql` then `20261226000115_shop_licences_billing.sql` in production (both checks true, 2026-12-15). Next: Finance sets each shop's licence price under Admin → Billing (no charge until set).
- Migration `20261225000114_ticket_queues.sql` (requests become tickets):
  - `support_tickets` gets `source` (customer / courier / shop), `shop_id`, `level` 1–3 (all new tickets start in L1), `level_changed_at`, `request_kind` (bank_change / new_agent / product_access), `request_status`. Request details live in `private.ticket_requests`; the old `private.partner_requests` rows are moved into tickets and the 0113 request table/functions dropped.
  - Permissions `queue.level_one` (given to roles with `support.manage`), `queue.level_two` (engineering + super admin), `queue.level_three` (super admin). Staff read a ticket via `private.ticket_readable(level)`, write via `ticket_writable(level)`.
  - `admin_ticket_move(id, level, note)`: escalate / send back with a required staff note (internal message, unassigned, reopened), audit `ticket_escalated` / `ticket_moved_down`, Telegram `ticket_level` → security group. `admin_ticket_queue`, `admin_ticket_counts` (menu badge), `admin_ticket` (full page data; bank numbers only for deciders).
  - Courier / shop: `partner_ticket_create` (topic, subject, details, optional request; max 10 a day, 5 open), `partner_tickets`, `partner_ticket`, `partner_ticket_reply` (no internal notes shown). Answers reach them by courier notification / email `partner_ticket_update`.
  - Decisions inside the ticket: `admin_ticket_decide` — bank changes need `finance.payouts` (Finance only), agents + product rights `partners.manage`.
- Migration `20261226000115_shop_licences_billing.sql`:
  - 1 free user per shop (the owner; moves to the oldest user if the owner leaves); every other active user is a paid licence. `private.shop_licences` kept in sync by triggers on `partner_staff` and `profiles`. Users existing at migration time pay from the 1st of next month.
  - Price per shop per month in `private.shop_billing` (not set = no charge), set by `billing.manage` (given to roles with `finance.payouts`). Charge is pro-rata by day; `bill_shop_licences()` (cron, service role) bills last month once per shop as a negative `partner_earnings` row (kind `licence`) → taken from the next shop payout.
  - `admin_billing(month)`, `admin_shop_billing(shop)`, `merchant_billing()` (owner only): sales, commission, shop share, licence charges per month and who holds an extra licence. `merchant_team` shows each person's licence; `merchant_products` returns the product `sku`.
- UI: Admin → Ticket queues (`/admin/queues`, L1/L2/L3 tabs; old `/admin/requests` redirects), ticket page with request panel + "Move to another queue"; Admin → Billing (+ per shop, linked from the partner shop page); courier + Business "Help & tickets" (new ticket, ticket view, replies); Business → Billing (owner) and licence badges on Team; product ID (`S-…`) shown on Business product pages. Cron `expire-orders` also bills licences.
- Tests: `99zzzzi_partner_requests_test.sql` rewritten for tickets/queues, new `99zzzzj_shop_billing_test.sql`; e2e courier (ticket, finance approval, L1→L2 move), marketplace (agent ticket, licence price, badges, owner-only Billing).

## Locked bank accounts, requests to Abiye, agent requests, product rights (requested 2026-12-15)
- Migration `20261224000113_partner_requests.sql`:
  - Bank lock: trigger `payee_banks_locked` — once saved, a courier / shop (any signed-in user without `finance.payouts`) cannot change `payee_banks` (`bank_locked`). First save still works.
  - Requests: `private.partner_requests` (RQ-1001…, kinds bank_change / new_agent / product_access / other; open → approved / rejected / closed). `partner_request_create` (couriers: bank_change + other; shops: other for anyone, the rest owner only; max 5 open; one open bank change per payee), `my_partner_requests` (bank masked), `admin_partner_requests`, `admin_agent_request_check`, `admin_partner_request_decide` (bank change → `payee_banks` + audit `payee_bank_set` by admin_request + shop owners emailed; new agent → profile + partner_staff from an auth user the action just created; product access → right given). Requester told: courier notification / email `partner_request_decided`. Telegram event `partner_request` → security & admin group. Error codes `bank_locked`, `request_open`.
  - Who decides: bank changes `finance.payouts`; agents + product rights `partners.manage`; questions `couriers.manage` (courier) / `partners.manage` (shop).
  - Product rights: `partner_staff.can_manage_products` (existing agents start without). `private.product_editor_required()` (owner or right) on create / update / state / images; stock stays open to all staff. `merchant_access`, `merchant_remove_product_access` (owner), `admin_set_product_access` (partners.manage, never the owner); `merchant_team` + phone / rights / waiting; `admin_partner_staff` + rights.
  - Owners can no longer add agents directly (`merchant_prepare_agent` / `merchant_add_agent` revoked): new agent = request with first name, last name, phone, Gmail (all required) + optional product right.
- App: courier Profile and Business Payment history show the locked account + "Request a bank account change"; new Requests pages (`/courier/requests`, `/business/requests`) with "Ask Abiye"; Business Team: agent request form, product-rights badge / ask / remove; product pages hide add / edit without the right. Admin → Delivery → **Courier & shop requests** (`/admin/requests`, waiting / answered, current vs new bank side by side, approve / reject with note; new agent → temporary password shown once to the admin). Admin → Partner shop → Team: Give / Remove product rights.
- Tests: db 99zzzzi (new) + products / team / finance updated; unit email + Telegram; e2e courier (bank change by request + Finance approval), partner (lock after first save), marketplace (agent by request + admin approval, no product rights); `npm run check`, `npm run test:db` pass.
- ✅ 0113 applied in production (owner confirmed the check 2026-12-15).

## Shop bot: groups connected before are removed (requested 2026-12-14)
- Migration `20261223000112_shop_telegram_no_groups.sql`: each group link (chat_id < 0) gets outbox event `shop_telegram_group_removed` (last message, then the bot leaves the group) + audit `shop_telegram_unlinked` (reason); group links and codes deleted; constraint `shop_telegram_private_chat` (chat_id > 0); `merchant_telegram_code` / `telegram_link_shop` revoked from everyone; `telegram_group` + the new event → 'shops'.
- App: `shops.ts` handles the event (message + `leaveChat`; another bot's group is skipped); order / test messages never go to a group id. Text `shopGroupRemovedText`.
- Tests: db 99zzzzh rewritten to connect by username (+ no codes, no group links, group event routing); unit +1; e2e shop-telegram 17/17; `npm run check`, `npm run test:db` pass.
- ✅ 0112 applied in production (owner confirmed the check 2026-12-14). Shop orders never go to groups (owner's decision). ✅ BotFather: Allow Groups turned off (owner, 2026-12-14).

## Shop bot kept private (requested 2026-12-14)
- Webhook: private chats only; replies only to a username a shop chose (linked / "already"); silent to strangers, people without a username and groups. Group connect removed from the webhook, the Business app and `telegram-actions.ts` (`merchant_telegram_code` / `telegram_link_shop` stay in the DB, unused). Business app never shows the bot's @name: the waiting note has an "Open the Abiye shop bot" button only. Admin → Notifications still shows the bot name (admins only). No migration.
- Owner (BotFather): Bot Settings → Allow Groups → off; optional: clear description / about text / picture.
- Tests: e2e shop-telegram 17/17; `npm run check`, `npm run test:db` pass.

## Shop bot not answering: webhook fix + Admin status (reported 2026-12-14)
- Cause: the shop bot's webhook was only set when an owner saved a username / made a group link, and was set to APP_URL as is — Telegram does not follow redirects (bare domain → www), so updates were lost.
- `src/lib/telegram/shops.ts`: webhook address resolved by following redirects; `ensureShopsWebhook` also runs on every shop dispatch (cron / after events) and on the Business My shop page; `shopsBotStatus()` (getMe + getWebhookInfo). Admin → Notifications → Telegram: **Shop bot** panel (bot @name, own token or orders-bot fallback, connected address, Telegram's last error) + "Connect the bot to this site again" (`reconnectShopsBot`, settings.manage, rate limited). No migration.
- Tests: e2e shop-telegram 19/19 (bot connected without an owner; admin panel + reconnect), telegram 37/37; `npm run check`, `npm run test:db` pass.

## Shop Telegram orders go to a chosen @username (requested 2026-12-14)
- Migration `20261222000111_shop_telegram_username.sql` (needs 0110): `private.shop_telegram_targets` (one username per shop), `private.telegram_shop_users` (people who wrote to the shop bot: username → chat, per bot), `private.shop_telegram.username`. `private.telegram_username` (normalises @x / t.me/x), `private.shop_telegram_link_user` (link + audit + queue "connected" message). Owner: `merchant_telegram_set_username` (drops a chat linked before; links at once if that person already opened the bot). Service role: `telegram_shop_user_seen` (webhook). `merchant_telegram_status` + username / waiting; `merchant_telegram_unlink` also forgets the username; `telegram_link_shop` (group by code) replaces the username.
- Telegram rule: a bot cannot write to a username that has never opened it — so the chosen person opens the shop bot and taps Start once.
- App: webhook handles private chats (link by username; tells others to ask the owner / set a username), group `/start <code>` unchanged. Business app My shop → Telegram: username field ("Send orders to this username"), waiting note with the bot link, "Or send orders to a Telegram group instead", test, disconnect.
- Tests: db 99zzzzh (+13), unit shop-telegram (+1), e2e shop-telegram 16/16, partner 49/49; `npm run check`, `npm run test:db` pass.
- ✅ 0110 + 0111 applied in production (owner confirmed the check 2026-12-14). ⏳ Optional: TELEGRAM_SHOPS_BOT_TOKEN in Vercel for a separate shop bot.

## Shops get paid orders on Telegram + prices in the Business app (requested 2026-12-14)
- Migration `20261221000110_shop_telegram.sql`: `private.shop_telegram` (one chat per shop, bot id) and `private.shop_telegram_codes` (one-time connect codes, sha256, 30 min). Owner: `merchant_telegram_code`, `merchant_telegram_test`, `merchant_telegram_unlink`; all shop staff: `merchant_telegram_status`. Service role only: `telegram_link_shop` (webhook), `shop_order_message(part)`, `shop_telegram_chat(shop)`. Trigger on `order_shop_parts` waiting→preparing (payment approved) queues `shop_order_paid` (once per part, only for connected shops). `private.telegram_group`: shop events → 'shops'. `merchant_parts` items + unit price / line total.
- App: `src/lib/telegram/shops.ts` (bot = `TELEGRAM_SHOPS_BOT_TOKEN`, else orders bot; webhook secret = HMAC of the token; getMe username; setWebhook on first connect; `dispatchShops` reads the message fresh and sends to the shop's chat; checks the chat was linked with the same bot), `shop-message.ts` (text: products with SKU, qty, unit price, line total, subtotal, fee, payout, next step, Business app link; no customer details), webhook `src/app/api/telegram/shops/route.ts` (secret header, rate limit per chat, `/start <code>` only). Business app: My shop → Telegram (connect to my chat / a group, test message, disconnect — owner; status for all); order cards show unit price and line total.
- Docs: DEPLOYMENT.md step 9, `.env.example`.
- Tests: db `99zzzzh_shop_telegram_test.sql` (23), unit `shop-telegram.test.ts`, e2e `shop-telegram.smoke.cjs` (14, mock Bot API), partner 49, marketplace 42, telegram 37.

## Shop owners edit the shop's bank account (requested 2026-12-14)
- Migration `20261220000109_shop_owner_bank.sql`: `merchant_set_bank(bank, holder, number)` (shop owner only via `private.shop_owner_required()`; audited with the last 4 digits); every active owner of the shop gets the email `shop_bank_changed` (last 4 digits only). Finance flags it ("Changed by the shop … confirm before paying" + Checked with them) — the 0108 `by_payee` logic.
- Business app: Payment history → "Add / Change the shop's bank account" form (number never shown back); action `src/lib/business/bank-actions.ts` (rate limit 5/hour). Payment history text: "Wrong account? Change it before the next pay day".
- Tests: db `99zzzzg` (54), unit email template, e2e partner (49), courier (74).

## Couriers edit their own bank account (requested 2026-12-14)
- Migration `20261219000108_courier_own_bank.sql`: `courier_set_bank(bank, holder, number)` (active couriers only; audited with the last 4 digits; the courier gets a "Bank account changed" notification in case someone else did it). `admin_finance_overview` bank now has `updated_at` and `by_payee` (changed by the courier / shop itself).
- Courier app: Profile → "Bank account for payments" (shows bank + last 4 digits; change form, number never shown back); Payment history links to it. Rate limit 5 changes/hour.
- Finance: a courier-made change is flagged "Changed by the courier … confirm it with them before paying" with a **Checked with them** button (re-saves as Finance, clears the flag); the payment confirm dialog warns while unchecked.
- Tests: db `99zzzzg` (47), e2e courier (74), partner (46).

## Couriers see their payment history (requested 2026-12-14)
- Migration `20261218000107_courier_payment_history.sql`: `courier_payouts_history()` (deliveries.own): each payment with date, amount, period, reference, note, bank used (last 4 digits) and every delivery / bonus / deduction it settled; plus the bank account on file (last 4 digits).
- Courier app: new page `/courier/payments`, linked from Earnings ("Full payment history"). Shared component `src/components/payments/payment-history.tsx` (also used by `/business/payments`).
- Tests: db `99zzzzg` (39), e2e courier (71), partner (46).

## Shop owners see their payment history (requested 2026-12-14)
- Migration `20261217000106_merchant_payment_history.sql`: `merchant_payouts()` (shop owner only, via `private.shop_owner_required()`): each payment with date, amount, period, reference, note, bank used (last 4 digits) and every order / refund take-back / deduction it settled; plus the bank account on file (last 4 digits).
- Business app: new page `/business/payments` ("Payment history"), linked from My shop and Earnings (owner only); agents get "Only the shop owner can see the payment history".
- Tests: db `99zzzzg` (37), e2e partner (46).

## Finance Excel of payments (requested 2026-12-14)
- Migration `20261216000105_finance_excel.sql`: `admin_finance_payouts(from, to)` (finance.payouts) and `admin_log_export('finance_payouts')`.
- Excel (Super Admin only, like every export; copy to the receipts Telegram group): sheet **Payments** (date, shop/courier, name, courier User ID, period, amount, lines, reference, bank used, note, by User ID) and sheet **What was paid** (every order, refund take-back and deduction each payment settled). Download from Admin → Finance (date range) or Admin → Excel exports.
- Tests: db `99zzzzg` (34), e2e partner downloads it.

## Finance: twice-a-month net payments to shops and couriers (requested 2026-12-14)
- Migration `20261215000104_finance_payouts.sql`: new permission `finance.payouts` (Super Admin; can be added to other permission sets); table `payee_banks` (bank accounts of shops/couriers, readable only with finance.payouts; changes audited with the last 4 digits only).
- Pay periods end on the 15th and the last day of the month (Europe/Warsaw); a period can be paid once it has ended. Net = earnings up to the end of the period (only orders still `completed`) **minus every unpaid refund take-back / deduction recorded so far** (also those made after the period). Earnings of orders returned/cancelled after delivery are **held**. Warning per shop for orders refunded to the customer with nothing taken back from the shop.
- `admin_finance_overview(period)`, `admin_finance_set_bank`, `admin_finance_pay(party, id, period, amount, reference, note)` (MFA; amount must equal the calculated net, so double payments and stale pages are refused; stores the period and the bank used; courier notified). `payout_schedule()` for the apps.
- Old `admin_pay_partner` / `admin_pay_courier` ("Mark as paid") removed; shop/courier pages link to **Admin → Finance → Shop & courier payments**. Business and courier Earnings pages explain the schedule and the next pay day.
- Tests: db `99zzzzg_finance_test.sql` (29) + older payout tests moved to Finance; e2e partner/courier pay through Finance.

## "Visit or contact us" only before sign-in (requested 2026-12-14)

- Home page: the "Visit or contact us" box (phone, address, hours) shows only to signed-out visitors; signed-in customers see categories and products. Contact stays in the menu and footer. Test: e2e `services.smoke.cjs` (45).

## Customers see the selling shop once payment is approved (requested 2026-12-14)

- Order page (`/order-success/<id>`): after the payment is approved, each marketplace item shows "Sold by <shop>" (links to the shop page); nothing before. The "payment received / order confirmed" email lists "Sold by / ሻጭ — <shop> — 2× item" per shop and says our courier collects and delivers everything together (`dispatchCustomerEmails` reads the shops when sending). No database change.
- Tests: unit email template, e2e `test:smoke:marketplace` (42).

## Marketplace: refunds taken back from the shop; shop products out of Abiye's stock alerts (requested 2026-12-14)

- Migration **0103** `20261214000103_marketplace_refunds_stock.sql` (needs 0102): `order_shop_parts.refunded_etb`; `admin_refund_order` gets optional `p_shop_part` + `p_shop_amount` (old 6-argument version dropped): only for a shop that handed its items over, not more than the refund nor than the shop's share left; records a negative `partner_earnings` adjustment ("Refund on <order>: <reason>") settled with the next payout, audit includes the shop. `admin_order_parts` / `merchant_parts` + refunded_etb. Low / out of stock in `admin_dashboard_stats`, `admin_analytics` (inventory block), `metrics_snapshot` (Grafana counts + sold_out / low_stock lists) and `private.alert_details` count Abiye's own products only.
- App: order page → Refunds → "Take it back from the shop that sold it?" (shop + amount); Marketplace shops panel shows what was taken back; Business app shows "−X refund" on the sale and the deduction with its reason in Earnings. Admin → Inventory lists Abiye's own products only.
- Tests: db `99zzzzf_marketplace_refunds_test.sql` (12), e2e `test:smoke:marketplace` (41).

## Marketplace phase 3: shop owner adds agents; "Sold by" and shop pages (requested 2026-12-13)

- Migration **0102** `20261214000102_marketplace_team_shops.sql` (needs 0101): `partner_staff.is_owner`; `partner_shops.slug` (from the name + 4 characters of the id, set on insert); `private.shop_agent_invites`. Functions: `merchant_team`, `merchant_prepare_agent` (owner, max 10 active people, email must be free) → app creates the sign-in account with the secret key → `merchant_add_agent(invite, user)` (only that new account with that email, created after the note; no take-over of existing accounts), `merchant_set_agent_active` (not self / owner / other shops; ends sessions), `admin_set_partner_owner`, `admin_partner_staff` + is_owner, `public_shop(slug)` / `public_shops(ids)` (anon: name, slug, city only, only while the shop sells and selling is on), `partner_me` + slug / is_owner.
- App: Admin → Partner shops → a shop → **Team** panel (Make owner / Remove owner). Business app → My shop → **Team** (owner only): list with last sign-in, Add agent (Gmail; temporary password shown once; agent sets up two-step login), Switch off / on (also blocks sign-in). My shop shows the public shop page link. Store: product page "Sold by <shop>" → `/sellers/<slug>` (the shop's products with sort / in-stock filter).
- Agents see the shop's orders, products and earnings like any shop user; only the owner manages the team. Abiye staff still manage every shop user under App users.
- Tests: db `99zzzze_marketplace_team_test.sql` (26), e2e `test:smoke:marketplace` (38).

## Marketplace phase 2: orders split per shop, commission, courier collects from each shop (requested 2026-12-13)

- Migration **0101** `20261213000101_marketplace_orders.sql` (needs 0100 first). **Turns marketplace selling ON** (approved shop products appear in the store; the switch is in Admin → Partner shops → Marketplace). Settings `marketplace.extra_stop_pct` = 100.
  - Table `order_shop_parts` (one row per shop in an order: subtotal, commission % fixed at checkout, commission, payout, 4-digit hand-over code, status waiting → preparing → ready → collected / cancelled). RLS: the shop sees its own part once paid; staff who can see the order.
  - `create_order`: shop products only while selling is on and the shop is open and selling; shop items can't be collected at our office (`marketplace_delivery_only`); delivery = city price + `extra_stop_pct`% for each extra place (our office counts as one place, each shop one more); courier earns the same.
  - Paid → parts "preparing" with a code; cancelled → parts cancelled; completed → `partner_earnings` kind `sale` = payout (paid with the shop's other earnings). `partner_earnings` now allows several rows per order (unique per order + shop + kind).
  - Functions: `merchant_parts`, `merchant_part_ready` (notifies the courier; a shop-only order becomes ready when every shop has packed — no office staff assigned), `merchant_part_handover` (shop types the code from the courier's app; 5 tries), `courier_shop_stops`, `admin_order_parts`, `admin_set_marketplace_options`, `marketplace_public` (anon: selling + extra stop %). `courier_pick_up` refuses until every shop part is collected (`shop_items_not_collected`). Low-stock alerts / count skip shop products.
- App: Business app home → **Sold on Abiye — to prepare** (items, payout after fee, courier name/phone, Packed button, courier's code; no customer details); shops that aren't pickup points only see this; nav badge counts it; Earnings marks sales and shows "Sales this month". Courier app: "Collect first from these shops" with address, map, phone, status and the code once packed. Admin order page → Items tab → **Marketplace shops** panel. Partner shops → Marketplace tab: selling switch + extra stop %. Checkout: office pickup hidden when the cart has shop items (note shown), delivery price includes extra places ("Collected from N places").
- Refund take-back and stock alerts: fixed in 0103; shop names for customers: see "Customers see the selling shop".
- Tests: db `99zzzzd_marketplace_orders_test.sql` (31), unit cart stops, e2e `test:smoke:marketplace` (30).

## Marketplace phase 1: shops sell their own products, staff approve (requested 2026-12-12)

Decisions (owner): Abiye collects the customer's payment and pays shops (sale − commission); commission % per shop with a default; one cart can mix shops (split per shop — phase 2); staff create shops and their accounts (no self sign-up). Plan: **M1** products + approval (this), **M2** orders split per shop + commission earnings + courier collects from each shop + delivery per shop, **M3** shop owner adds agent accounts + "Sold by" / shop pages.

- Migration **0100** `20261212000100_marketplace_products.sql`: permission `products.approve` (Super Admin + every set with products.manage); `partner_shops.sells / is_pickup / commission_pct`; settings `marketplace` (private) `{selling: false, commission_pct: 10}`; `products.shop_id / review_status / review_note / submitted_at / approved_at / reviewed_by` (guard: a shop product is active only when approved); `product_images.approved`; table `product_change_requests` (one open per product; RLS: own shop or products.view); storage: shops upload only to `product-images/shops/<shop>/…`. Functions: `merchant_create_product`, `merchant_update_product` (not yet approved → edited + resent; live → change request), `merchant_set_stock` (at once, inventory history), `merchant_set_product_state` (listed / hidden / removed=archived), `merchant_add_image` / `merchant_remove_image` (photos wait; can't remove the last approved photo of a live product), `merchant_products`; `admin_product_approvals`, `admin_product_approval_count`, `admin_review_product`, `admin_review_change` (reject needs a reason; rejected photos returned for file deletion); `admin_set_shop_marketplace`, `admin_set_default_commission`; `public_partner_shops` only pickup points; `partner_me` + sells / commission / selling_live / products_pending. **Selling switch off**: approved shop products stay hidden in the store and `order_items` refuses them until M2 turns `marketplace.selling` on.
- App: Business app **Products** tab (only for selling shops; count of waiting products): list with states, Add product (details → photos), product page (reason when not approved, change waiting, stock, photos with "waiting for approval", hide / show / remove). Admin → Products → **Product approvals** (menu badge; New products / Changes & photos: now vs new, photos; Approve / Reject with reason). Partner shop page → **Marketplace** panel (Sells on Abiye, Pickup point, Commission %); Partner shops → Marketplace tab (default commission), "seller" / "no pickup" badges.
- Not yet (M2): low-stock alerts / inventory page still count shop products; admin Products list doesn't show the seller.
- Tests: db `99zzzzc_marketplace_products_test.sql` (34), e2e `test:smoke:marketplace` (21).

## "Why shop with us" only before sign-in (requested 2026-12-12)

- Signed-out visitors: "Why shop with us" now sits right under the welcome banner (Sign in / Create account), before the categories. Signed-in customers don't see it: home is categories and products. Test: e2e `services.smoke.cjs`.

## Cart label on the basket icon (requested 2026-12-12)

- The basket icon in the customer app's top bar now shows the word "Cart" (Amharic "ጋሪ") next to it; the item count badge sits on the icon. Fits at 360 px wide. Test: e2e `services.smoke.cjs` (41).
- Same day: "Cart" everywhere in the customer app's English text (buttons, toasts, cart page, checkout, errors, Help, printing price email + push). Amharic already said ጋሪ. Admin too (Follow-up → "Carts not checked out", dashboard hint, promotions, data reset list, security reasons — the old database text "Leaves baskets…" is reworded on screen, no migration).

## Super Admin password change needs the authenticator code; service notices; home & menu (requested 2026-12-12)

- My account → Change password: for the Super Admin a 6-digit authenticator code is required as well as the current password (`changePassword` in `src/lib/auth/actions.ts` checks it with Supabase MFA after the current password; a wrong code is logged as `admin_mfa_failed`). Other staff unchanged.
- Manage services: a paused service only stops itself. Shopping was never blocked by printing being off (verified with the checkout suite); the cart and checkout showed "Printing orders are temporarily unavailable" whatever was in the basket. Now the printing / shop notice appears only when the basket holds that kind of item (`CartView` / `CheckoutForm` `notices` prop).
- Home: signed-in customers land straight on the categories and Shop now; the welcome banner (title, text, Sign in / Create account) shows only to signed-out visitors. The Home link moved from the top bar to the first row of the side menu (above My orders); the logo still opens home.
- Tests: e2e `screen-lock.smoke.cjs` (24: staff no code, Super Admin wrong/right code), `services.smoke.cjs` (40: home without banner, Home first in side menu, printing off + products basket → no notice, checkout works), `storefront.smoke.cjs` updated.

## Neutral password reset page with Cancel / Save (requested 2026-12-12)

- `/admin/password` (linked from the team sign-in page, courier profile and Business app): title "Password reset", no mention of staff / admin / courier / Super Admin; buttons **Cancel** (back to where the person came from, else the sign-in page) and **Save**; hint "Forgot your current password? Ask for a temporary password." Sign-in page link renamed "Password reset". My account → Change password / PIN already had Cancel + Save.
- Test: e2e `courier.smoke.cjs` (66: no role words, Cancel and Save, Cancel goes back).

## Any switched-off service = gone from the customer app (requested 2026-12-12)

- When Admin → Manage services → Printing is off, printing disappears from the customer app: header menu link, side drawer card (already), home page (department tile — grid becomes 2 columns —, hero button, printing call-out), About us service list, Help section + contents link, the app's "Printing" shortcut and description in the manifest. A direct visit to /printing still shows "temporarily unavailable" (+ message); customers' existing printing jobs stay visible in My orders. No database change.
- Online shop off (same day): Cosmetics / Electronics menu links, product search, home "Shop now", category tiles, banners, featured and offers lists, About us cosmetics / electronics, Help "Find products" section, the "Shop" app shortcut. The basket stays while printing is on (printing jobs are paid through it) and goes when both are off. Direct visits to /shop or a product still show "temporarily unavailable".
- Wallet off: "My balance" in the side menu, the balance card on My account (kept while the customer still has money on it), Help wallet section; checkout already offered no balance payment. Reviews off: stars on product cards and pages, the whole reviews section and review box, "Write a review" on completed orders, the reviews line in Help. New accounts off: Create account on home (already), sign-in page, side menu, printing page, Help link. Help sections / lines / links carry an optional `service` tag (`src/content/help.ts`).
- Test: e2e `services.smoke.cjs` (34).

## Admin menu grouped (requested 2026-12-12)

- `ADMIN_ROUTES` entries carry a `group` (`ADMIN_GROUPS`: Sales & orders, Products, Delivery, Customers & app users, Staff, Support, Reports, Security, System; Dashboard on top without a heading) and are ordered by group. The sidebar / mobile menu shows a small heading per group, only when the person sees something in it. Permissions per section unchanged.
- Moves: Stalled checkouts → Sales & orders; Promotions, Reviews → Products; Signed-in users → Customers & app users; Staff performance → Staff; Excel exports → Reports; Settings / Manage services / Notifications / Export & reset → System.
- Test: unit `admin-menu.test.ts` (groups contiguous, people sections next to each other).

## Monitoring alerts with details (requested 2026-12-09)

- Migration **0099** `20261209000099_alert_details.sql`: `private.alert_details()` — for each Grafana alert the latest 5 items with exact time, what happened, item (order / top-up / ticket number, SKU, plate, sign-in network fingerprint), the user it is about (User ID), who triggered it (User ID + role name) and the reason (sign-in failure reason from kind + metadata via `private.signin_reason`, admin change reason / note or "changed: fields", late-delivery kind, wrong PIN count + app, cancel reason, stock vs limit, expiry date …). `metrics_snapshot_for()` adds it as `alert_details`. Helpers `private.role_name`, `person_role`, `alert_item`, `audit_subject`. Never names, emails or phones.
- Also in 0099: `private.audit_row_change` skips profile updates that only move `last_active_at` (the 0095 heartbeat was logged as "Staff member changed" and counted as a sensitive admin change by Grafana).
- App: `/api/metrics` → `abiye_alert{…, details="09 Dec 14:03 · ET-10012 · … · user 459631 · by 361237 (Operations) · reason\n… and N more"}` (Warsaw time, ≤ 5 lines, ≤ 1000 chars, no markup / quotes). Empty until 0099 is run (IDs keep working).
- Grafana: the 16 `abiye_alert` rules get a `details` annotation; new Telegram message template (start / fixed time in Warsaw time + Details block); docs/GRAFANA.md example lines per alert.
- Tests: db `99zzzzb_alert_details_test.sql` (10), unit prometheus (+2), e2e metrics (13).
- ✅ Owner re-imported the alert rules (2026-12-09). ⏳ Confirm: 0099 run (check query true) and the new Telegram template saved + tested.

## App users + Permissions sections (requested 2026-12-09)

- New permission **`app_users.manage`** (migration **0098**): Super Admin only by default; give it to others (e.g. Engineering) under Permissions → Per person. It works ONLY on app users: `private.require_user_permission(target, permission)` lets a holder through when the target is a customer (no staff profile), a courier or a shop user — never internal staff. 0098 patches the existing one-person admin functions (customer details / access / temp password / delete prep / wallet adjust, staff details / HR / remove / two-step log, courier vehicle, shop link, sign-out, duty) from their installed definition to use that scoped check (fails loudly if a check moved); `admin_create_staff_profile` lets holders create couriers / shop users only.
- **App users** (`/admin/app-users`): tabs Customers / Couriers / Shop users (search by name, User ID, email, phone; 100 per page) + Add app user (courier / shop user with a temporary password; invite a customer). Per person (`/admin/app-users/[id]`, data from `admin_app_user()` jsonb): read-only mirror of their app — profile, orders, wallet + top-ups, offers, duty & cities, deliveries, earnings + payouts, notifications, vehicle & documents, shop + shop orders, HR, support tickets, sign-in & phone-alert devices, activity — and Manage account: temporary password / reset email / invite again, two-step reset (couriers, shop users), sign out everywhere, remove devices, deactivate (reason) / reactivate, delete (only without orders / deliveries). Money: customer wallet correction; courier / shop-user bonus or deduction with a reason (needs two-step login). All recorded under the staff member's name.
- Moved out of other pages: Customers (details edit, Manage account, wallet correction, invite → links to App users), Couriers (vehicle & HR → App users; payouts and the Super Admin bonus / deduction stay), Partner shops (Shop staff tab → App users → Shop users; menu badge for unlinked shop users moved to App users), Staff `[id]` HR for couriers / shop users redirects to App users, User ID links open App users for holders.
- **Staff** = internal staff only (Courier / Shops teams and their people hidden; no permission columns). **Permissions** (`/admin/permissions`, staff.manage): Per person (set + personal extras), Permission sets, Who has what (`admin_permission_holders()`). Staff no longer see their own permission set (header, My account) unless they are admins.
- Tests: `99zzzz_app_users_test.sql` (scoping: never internal staff, two-step for money, reasons, audit), e2e `test:smoke:app-users` (14 checks); updated customers, wallet, phone-accounts, courier, partner, search-permissions, staff-teams.
- Follow-up: **Customers** removed from the menu — `/admin/customers` opens App users → Customers for `app_users.manage` holders (search kept); staff with only `customers.view` still get the read-only list via the App users menu entry. Customer list marks "· not confirmed" (unconfirmed email). Customer pages (`/admin/customers/[id]`: orders, offers, activity) stay.
- Follow-up: **Delivery settings** (home delivery / pickup, payment window, delivery discount steps, cities & fees) moved from Settings to **Couriers & delivery → Delivery settings** (settings.manage; shared component `src/components/admin/delivery-settings.tsx`). `/admin/settings?tab=delivery` redirects there.
- ✅ Owner ran 0098.

## Speed (requested 2026-12-09)

- `vercel.json` `regions: ["dub1"]`: website functions run in Dublin, next to the Supabase database (Ireland, eu-west-1) — before, every database call crossed the Atlantic (Vercel default: Washington DC).
- Admin badges no longer hold up pages: the layout passes `getAdminBadges()` as a promise; `AdminBadgesProvider` streams it in (`use()` under Suspense) and keeps the 1-minute refresh. Tests wait for `html[data-badges=ready]` (`badgesReady` in `_admin.cjs`).
- Migration **0097** `staff_two_step_users()` (service role): Staff page reads two-step login status in one query instead of one sign-in-service call per staff member. Test stub: `auth.mfa_factors`. Falls back to the old per-person lookup until 0097 is run.
- ✅ Owner ran 0097.

## Current password / PIN to change them; open tabs leave when signed in elsewhere (requested 2026-12-09)

- Migration **0096** `20261209000096_confirm_current_password_pin.sql`: `public.verify_password(user, password)` (service role only; bcrypt check against `auth.users`, no new sign-in so the session keeps aal2); `staff_set_lock_pin(new, current)` returns jsonb — current PIN required once one is set, wrong ones counted (5 → refused 15 min, audited `screen_pin_wrong_current`).
- App: My account → Password and Screen lock PIN are closed until **Change password / Change PIN** (current + new twice → **Save** → closed again with a confirmation). `changePassword` checks the current password (rate limited, security event on a wrong one).
- One sign-in per account: already ended other sessions at sign-in (0044); now open tabs ask `/api/session` every 15 s and on focus, and go to the sign-in page ("signed in on another device") within seconds instead of at the next click (admin, courier, Business, shop).
- Tests: db 99zzzy (+6); e2e `screen-lock.smoke.cjs` (20: PIN/password change flow, sign-in elsewhere). Test stub: `auth.users.encrypted_password`.
- ⏳ Owner: run 0096 (after 0095).
- Courier app: "Go on duty" now closes the city screen and opens My deliveries with "✓ You are on duty"; when already on duty the screen is "My cities" → "Save my cities".
- Courier app: the Phone alerts card moved from My deliveries to Profile.

## Screen lock with PIN, 3 h admin sign-out, idle → off duty (requested 2026-12-09)

- Migration **0095** `20261209000095_screen_lock_idle_duty.sql`: `profiles.last_active_at`, `profiles.screen_locked_session` (lock belongs to the current sign-in); `private.staff_lock_pins` (bcrypt PIN, failed attempts; RLS on, no API access); `private.screen_locked()`; `private.require_permission` refuses everything while locked (`screen_locked`); `my_admin_context` adds `locked`, `has_lock_pin`; `staff_set_lock_pin` (4–6 digits, not 1111 / 1234-style → `weak_pin`), `staff_lock_screen` (`pin_not_set`), `staff_unlock_screen` (5 wrong → off duty + app signs out); `staff_heartbeat` (portal activity, every ~4 min) + `private.expire_idle_duty()` (on duty, no activity 3 h → off duty, audited `duty_off_idle`); `pick_on_duty_staff` skips idle staff.
- App: `IDLE_MINUTES.admin` = 180 (3 h); header lock button (`lockScreen`); `/admin/locked` (PIN, passive idle timer, sign out); `requireAdmin` redirects to it while locked; My account → Screen lock PIN; login message for `reason=locked`; Duty board runs the idle check first; Activity labels.
- Staff page: reads every staff record (1000 per request) and only staff emails (`staff_account_emails`, service role) — it used to miss people once there were more than 1000 records / sign-in accounts.
- Tests: db `99zzzy_screen_lock_idle_duty_test.sql` (23); e2e `screen-lock.smoke.cjs` (13); `idle-signout` updated to 3 h.
- ⏳ Owner: run 0095 (after 0094). Each employee sets a PIN in My account.

## Duty board, courier phone alerts, 48 h agent sign-out (requested 2026-12-08)

- Migration **0094** `20261209000094_duty_board_courier_push.sql`: permission `staff.duty_manage` (Super Admin by default; give it by hand to managers / engineers in Permission sets or per person); `admin_duty_board()` (employees + couriers, on duty since, open work, cities; partner-shop staff excluded); `admin_set_duty(user, on)` (couriers via `courier_profiles`, staff via `profiles` + picks up waiting work; audited `duty_on_by_manager` / `duty_off_by_manager`); `claim_push_device` also accepts couriers / partner staff; trigger `courier_notifications_push` → outbox push `courier_alert` for every new delivery / ready-for-pickup notification.
- App: `/admin/duty` Duty board (Employees / Couriers tabs, Set on / off duty); courier app "Phone alerts" card (`CourierPhoneAlerts`, `saveCourierPush`) — Web Push with high urgency, `requireInteraction` + long vibration in `sw.js` v3, so it rings on the phone's main screen while the app is closed (needs internet; on iPhone the app must be installed to the home screen first). Courier + Business apps: idle sign-out after 48 h (`IDLE_MINUTES.courier`).
- Tests: db `99zzzx_duty_board_push_test.sql`; e2e `staff-duty.smoke.cjs` (Duty board section).
- ⏳ Owner: run 0094 (after 0093). Couriers open the courier app and tap "Turn on phone alerts".

## On / off duty + automatic assignment (requested 2026-12-08)

- Migration **0093** `20261208000093_staff_duty_auto_assign.sql`: `profiles.on_duty / on_duty_since / last_auto_assigned_at`; `private.pick_on_duty_staff(kind)` (on duty, active, not manager / super_admin / courier / partner, has orders.update_fulfillment or support.manage; fewest open items, then longest since last assignment); `auto_assign_order_staff`, `auto_assign_ticket_staff`, `assign_waiting_work` (oldest first); triggers `orders_auto_assign_staff` (payment verified) and `support_tickets_auto_assign_staff` (new ticket); `staff_set_duty(on)` (own; going on duty picks up waiting work; audited); deactivated / deleted → off duty.
- App: header **On duty / Off duty** switch for every employee (`DutyToggle`, `setMyDuty`); sign-out and idle sign-out end the duty; Staff department cards show "● n on duty", rows an On duty badge; Activity labels.
- Tests: db `99zzzw_staff_duty_test.sql` (11); e2e `staff-duty.smoke.cjs` (7).
- ⏳ Owner: run 0093 (after 0090–0092). Staff who should get support tickets need "Answer support tickets" (support.manage).

## Managers, request templates, delivery Telegram group, courier trip pay (requested 2026-12-08)

- Owner's choices: managers = Manager / Super Admin sets only; access requests only by the person's manager (for a team member; Super Admin decides); delivery steps + Grafana delivery alerts to a new delivery bot; courier pay for several orders in one trip by rules the owner sets, customers' fee unchanged.
- Migration **0092** `20261208000092_managers_templates_delivery_trips.sql`: `profiles.manager_id` (+ trigger: manager must have the manager / super_admin set, not self; `admin_set_staff_manager`; `my_team_members()`; `private.profile_has_permission`); `internal_ticket_templates` (kind, name, category, labels[], body hint, active; 7 starters; `admin_save_ticket_template` for Engineering); `internal_tickets.for_profile_id / template_id / fields`; `staff_create_ticket` redefined (for, template, labels; access only by the manager or Super Admin, never for yourself — `not_their_manager`); `admin_decide_ticket` gives access to the person it is for; `can_see_internal_ticket` + `internal_ticket_people` include that person; `telegram_group`: delivery_update / delivery_test → 'delivery'; `admin_queue_group_test` + 'delivery'; courier trip pay: `courier_earnings.full_amount_etb / trip_note`, setting `courier.trip` {enabled, window_minutes, same_city, extra_pct, min_extra_etb}, before-insert trigger `courier_earnings_trip_pay`, `admin_set_trip_pay` (Super Admin). New errors invalid_manager, not_their_manager.
- App: Staff → **Teams** (departments as cards → click for the members page with Manager column, Add to this team, rename / remove; no expanding, the separate Teams tab removed); Add staff member has a Manager field. Internal requests: template picker with label fields, "For" (myself / team member), access option only for managers, Templates tab for Engineering, request page shows For + labels. Delivery group (TELEGRAM_DELIVERY_BOT_TOKEN / _CHAT_ID; until set, delivery steps use the orders bot), Notifications panel + test. Couriers & delivery → **Trip pay** (Super Admin); courier app earnings show the trip note. Grafana: 5 delivery rules labelled `team: delivery` + docs 4d (route to Telegram – Delivery).
- Tests: db `99zzzv_managers_templates_trips_test.sql` (18), 99zzzo updated; e2e staff-teams (department cards, members page, manager), internal-tickets (template labels, manager-only access), admin / member-id / mfa / search-permissions open the person's department.
- ⏳ Owner: run 0092 (after 0090, 0091); create the delivery bot + group, add TELEGRAM_DELIVERY_BOT_TOKEN and TELEGRAM_DELIVERY_CHAT_ID in Vercel; re-import Grafana alert rules + add the delivery route; set Trip pay; give staff their managers.

## Staff teams / departments (requested 2026-12-08)

- Migration **0090** `20261208000090_staff_teams.sql`: table `staff_teams` (built-in Engineering, Operations, Courier, Shops; RLS read for admins, writes via functions), `profiles.team_id`; existing staff filed by permission set (courier → Courier, partner → Shops, engineering → Engineering, others → Operations), same default for new staff (trigger `profiles_default_team`); `admin_save_team`, `admin_delete_team` (not built-in; members keep access, no team), `admin_set_staff_team` (staff.manage, audited).
- App: Staff → **Teams** tab (each team with its people, permission set and status; rename / describe / remove; add a team) and a **Team** column in the Team list (Edit → Save). Actions `saveTeam`, `deleteTeam`, `setStaffTeam`; Activity labels.
- Tests: db `99zzzu_staff_teams_test.sql` (11); e2e `staff-teams.smoke.cjs` (7); staff-related suites re-run.
- Staff → Team now lists staff grouped by team (one scrollable table per team, plus "No team"), each with "Add to this team"; the Teams tab only names / describes / adds / removes teams (counts link to Team). `Table` gained a `height` prop. e2e staff-teams updated (7).
- Migration **0091** `20261208000091_super_admin_engineering.sql` (owner's request): Super Admins default to Engineering; existing Super Admins still in Operations moved there.
- ⏳ Owner: run 0090 and 0091.

## Phone accounts (SMS later) + no order / payment emails (requested 2026-12-04)

- Owner's choices: stop order & payment emails for everyone; phone sign-up now with approval required; phone users who forget the password get a temporary password from staff; email sign-ups stay Gmail-only.
- Migration **0089** `20261204000089_phone_accounts_no_order_emails.sql`: phone accounts sign in with a hidden address `<digits>@phone.abiye.invalid` (never emailed) created only by the website server with a one-time pass (`private.phone_signup_passes`, `allow_phone_signup` service role) — `refuse_other_email_domains` refuses it otherwise; `handle_new_user` stores the sign-up phone only when the login is confirmed (phone accounts) — email sign-ups claim it when the email is confirmed (`claim_signup_phone` trigger), so nobody can block a number with an unconfirmed sign-up; `login_email_for_phone` (service role) lets any customer sign in with their phone; `customer_email_filter` (outbox before-insert) drops customer_order_* / customer_printing_* / customer_topup_* emails and every email to phone accounts (push unaffected); `admin_temporary_password` (customers.manage, audit `temporary_password_set`).
- App: sign-up "Sign up with Email / Phone number" (`signUpWithPhone`: checks, rate limit, then secret key: pass + `auth.admin.createUser` + sign in → /account "Under verification"); sign-in field "Email or phone number"; forgot password with a phone → "contact us" message; temporary password → `/account/reset-password?temporary=1` until changed (`user_metadata.must_change_password`); `loginLabel` shows the phone instead of the hidden address (account pages, checkout, header, order / printing pages, admin customer + approvals); admin Customers → Manage → "Give a temporary password" (shown once). Messages en/am. docs/SMS.md (what is left for SMS).
- Tests: db `99zzzt_phone_accounts_test.sql` (16), 99zzzr updated; content tests of customer messages disable the new email filter (8 files); test stub `auth.users.raw_app_meta_data`; e2e `phone-accounts.smoke.cjs` (12).
- ✅ 0089 applied in production (owner confirmed 2026-12-04).

## Delivery-monitor clock no longer logged (reported 2026-12-04)

- The monitor writes `delivery_monitor.last_scan_at` into website_settings every 5 min; the audit trigger logged it as "Changed — Website settings" by whoever had the admin open, and Grafana counted it as a sensitive admin change. Migration **0088** `20261204000088_quiet_monitor_tick.sql`: `private.audit_row_change` skips updates that change nothing (besides updated_at / updated_by) or only `last_scan_at` in website_settings. Old entries stay (the log is append-only; clear them with Export & clear if wanted). Test db `99zzzs_quiet_monitor_tick_test.sql` (4).
- ✅ 0088 applied in production (owner confirmed 2026-12-04).

## One account per email and per phone; +251 phones (requested 2026-12-02)

- Migration **0087** `20261203000087_unique_customer_identity.sql`: `private.phone_in_use`; trigger `customer_accounts_phone_unique` (error `phone_taken`) on insert / phone change; unique index on `customer_accounts(phone)` only when existing data has no duplicates (notice otherwise); `signup_identity_check(email, phone)` → ok / email_taken / phone_taken (service role only — no account fishing); `my_phone_available(phone)` (signed-in customers); `handle_new_user` keeps the sign-up phone when valid and free. Phones stay `+251 9…` / `+251 7…` (existing check constraints on customer_accounts, customers, orders, printing_jobs).
- App: sign-up asks for the phone (required, `PhoneInput` with a fixed +251 prefix — `src/components/ui/phone-input.tsx`, also on profile, checkout, admin customer page); sign-up refused with a clear message when the email or phone belongs to any account (active, waiting or deactivated) — checked with the secret key after validation and the rate limit; checkout / printing / profile refuse a phone used by another account. New error code `phone_taken` (errors.ts, messages en/am, admin messages); account errors emailTaken / phoneTaken / phoneRequired.
- Tests: db `99zzzr_unique_customer_identity_test.sql` (8); e2e account (sign-up phone, duplicate email / phone, non-+251 refused); test helper `uniquePhone()` (random numbers so runs never collide).
- ✅ 0087 applied in production (owner confirmed 2026-12-02); no accounts share a phone, so the unique index was created.

## Grafana only + IDs in every alert; alerting cleanup (requested 2026-12-02)

- Migration **0086** `20261203000086_grafana_only_alert_ids.sql`: `metrics_snapshot.alert_ids` — per alert the User IDs (6 digits) / order / top-up / ticket numbers / SKUs / plates (never names or emails); "waited too long" lists hold only items past the limit (payments & top-ups 1 h, no courier 30 min, accounts 2 h, refunds due 1 day) so rules fire at once. Helpers `private.member_of_email`, `private.expiring_ref`. `telegram_filter`: monitoring / security / admin-change / stock events are never queued (Grafana is the only source); `admin_set_grafana_alerts` dropped; setting `monitoring.grafana_alerts` removed.
- App: `/api/metrics` adds `abiye_alert{alert, ids, link}` (link = Super Admin address + admin page); METRICS_TOKEN env support removed (token from the admin only). Stock Telegram group removed (TelegramGroup, env, Notifications page, test button); Grafana switch and the security / admin feed switches removed from Admin → Notifications; texts on Delivery monitor and Documents say Grafana alerts.
- Grafana: alert rules rewritten to `abiye_alert{alert="…"}` with `{{ $labels.ids }}` in the summary and `link` annotation (25 rules); contact-point message template with "Open in admin". docs/GRAFANA.md (rules table regenerated, "Which alert goes where", cleanup), DEPLOYMENT.md.
- Tests: db 99zzzm (+IDs, no email), 99zzzp, 99zza, 99zzk, 99zzzl, 99zzzj, 99zzzb, 99zzg updated; unit prometheus (+IDs/link); e2e metrics (12), telegram-feed (29), documents (11).
- ✅ 0085 + 0086 applied in production (owner confirmed 2026-12-02). ⏳ Owner: re-import alert rules; update the Grafana message template; delete Vercel variables TELEGRAM_STOCK_BOT_TOKEN, TELEGRAM_STOCK_CHAT_ID (and METRICS_TOKEN if present).

## Staff never "waiting for approval" (reported 2026-12-02)

- Grafana showed 1 account to approve, the admin page none: a staff / courier / partner login with a customer-account row still "pending" (the page leaves staff out, the metric did not). Migration **0084** `20261203000084_staff_not_pending.sql`: existing staff rows → approved; trigger on `profiles` insert approves the person's customer row; `customer_accounts` before-insert approves rows of existing staff. Test db `99zzzq_staff_not_pending_test.sql` (5).
- ✅ 0084 applied (owner confirmed 2026-12-02).
- Migration **0085** `20261203000085_signin_alerts_15m.sql`: metric `security_events_15m{kind}`; Grafana rules "Customer sign-in failed" and "Staff sign-in failed" (25 total). docs/GRAFANA.md table "Which alert goes where". ✅ 0085 superseded by 0086 (run both).

## Revenue in sync (dashboard = Grafana) + Grafana takes security alerts (requested 2026-12-02)

- Migration **0083** `20261203000083_revenue_sync_grafana_security.sql`: `private.order_net_revenue(o)` (paid − refunded; 0 when cancelled after payment), `private.order_refund_due(o)` (cancelled after payment, not paid by balance, not refunded yet), `private.is_sensitive_admin_action(action, entity)`. `admin_dashboard_stats` redefined: revenue total / 14 days / daily bars use the rule; paid orders exclude cancelled (`orders_cancelled_paid` separate); `refunds_total`, `cancelled_paid_etb`, `refunds_due_etb`. `metrics_snapshot` redefined: revenue today / month net (same rule), `revenue_gross_month_etb`, `orders_cancelled_after_payment_month`, `refunds_due_etb`, `security_high_risk_emails`, `staff_signins_today`, `admin_changes_15m` / `_today`. `telegram_filter`: with the Grafana switch on, also drops `security_event`, `security_alert`, `admin_action` (owner's choice "Security + admin too"); work messages stay.
- App: dashboard card "Revenue (after refunds & cancellations)", "Paid orders" hint with cancelled-after-payment, new "Money to give back" card; chart title. Prometheus: 9 new metrics. Grafana: dashboard row "Money back and security alerts" (6 panels), 3 new alert rules (23 total: suspicious email, sensitive admin change, money to give back); docs/GRAFANA.md. Notifications page text for the switch.
- Tests: db `99zzzp_revenue_sync_test.sql` (11), `99zzzm` updated; unit prometheus (+ every Grafana panel / rule uses a real metric).
- ✅ 0083 applied in production (owner confirmed 2026-12-02). Grafana: dashboard re-imported, 23 rules imported (folder "abiye-alert-rules.yaml", not paused), new bot + group "Abiye Monitoring" as contact point "Telegram – Monitoring" on the Default policy. ⏳ Owner: tick "Monitoring alerts are sent by Grafana".

## Edit lock on saved information (requested 2026-12-02)

- `ActionForm` (`src/components/admin/action-form.tsx`): forms whose button starts with "Save" are read-only (fields in a disabled fieldset) until **Edit** is clicked; then Save / Cancel (Cancel restores the values); after a successful save they lock again. `locked={false}` opts out (support reply form, first printing quote), `locked` forces it. Applies to every section (staff, settings, couriers, partners, products, banners, categories, promotions, documents, notifications, services, KPI targets, courier app profile …). No migration.
- e2e helper `edit(page, field)` in `tests/e2e/_admin.cjs`; suites updated to unlock before editing.

## Internal requests: engineering tickets, access and approval requests (requested 2026-12-02)

- Migration **0082** `20261202000082_internal_tickets.sql`: permissions `internal_tickets.create` (every admin-portal set except courier / partner; new sets get it by trigger) and `internal_tickets.engineering` (new built-in set **Engineering** + Super Admin; Engineering also gets dashboard.view). Tables `internal_tickets` (number IT-1001…, kind engineering / access / approval, category, priority, status, requested_permission, requester, assignee, decision) and `internal_ticket_messages` (RLS: requester; engineering for engineering tickets; Super Admin all). Functions `staff_create_ticket`, `staff_ticket_reply` (requester answer → back to Open), `admin_ticket_update` (engineering: status / assignee / note), `admin_decide_ticket` (Super Admin + MFA; reject needs a reason; approving ACCESS inserts into profile_permissions at once), `staff_ticket_seen`, `internal_ticket_counts`, `internal_ticket_people` (names for tickets the caller sees + engineers). Telegram `internal_ticket` → security & admin group (new, resolved, closed, approved, rejected). Audit internal_ticket_created / _status / _approved / _rejected.
- App: Admin → **Internal requests** (`/admin/internal-tickets`): tabs My requests (yellow “New answer”), New request (type cards, category, priority, plain-language permission picker hiding what the person has), Engineering queue, Approvals (Super Admin); ticket page with conversation, engineering controls, approve / reject. Yellow menu marker = my new answers + open engineering tickets + pending approvals. Text only (owner's choice).
- Tests: db `99zzzo_internal_tickets_test.sql` (22); e2e `internal-tickets.smoke.cjs` (21). db test 30 now empties the outbox first (setup-time “System changed a setting” alerts passed the 50-per-batch worker limit).
- ✅ 0082 applied in production (owner confirmed 2026-12-02). Owner: give engineers the “Engineering” permission set in Staff.

## Delivery PIN at payment, refunds, earning adjustments (requested 2026-12-02)

- Bug: the customer saw the delivery PIN only on the order page once the courier had picked up. Migration **0081** `20261202000081_pin_refunds_adjustments.sql`: trigger `orders_delivery_pin` makes the PIN when the payment is verified (delivery / partner); backfill for open orders. App: PIN on the order page from payment, in My orders, in the confirmation email; push says the PIN is on the order page.
- Refunds (permission `refunds.manage`, Super Admin + MFA): `order_refunds` (amount, method bank_transfer / cash / wallet / other, reason kind + text, reference), `orders.refunded_etb` (order stays "paid"; revenue = paid − refunds), `admin_refund_order` (wallet → `wallet_post` 'refund'), `admin_refunds(from,to)`; Telegram `order_refunded`, customer email / push `customer_order_refunded`, audit `order_refunded`, Excel kind `refunds`, Grafana `abiye_refunds_today_etb` / `_month_etb`. Admin: order page "Refunds (money back)" panel; dashboard "Revenue (after refunds)"; Sales reports refunds + net sales; Exports → Refunds; customer order page shows refunds.
- Earning adjustments: `courier_earnings` / `partner_earnings` get `kind` (delivery / adjustment), `reason`, `created_by` (adjustments have no order, may be negative); `admin_adjust_earning(party, id, amount, reason, order_number)`; counts of deliveries exclude adjustments (courier_me, admin_couriers, partner_me, admin_partner_shops redefined); sums / payouts include them. Admin: "Bonus or deduction" on courier and partner shop pages; apps show them.
- Reset test data also clears order_refunds. Tests: db `99zzzn_pin_refunds_test.sql` (13); e2e `courier.smoke.cjs` (60), export-reset (18); all 44 browser suites pass.
- ✅ 0081 applied in production (owner confirmed 2026-12-02).

## One order flow (requested 2026-12-01)

- Migration **0080** `20261201000080_unified_order_flow.sql`: `orders.ready_at`; `admin_start_preparing(order, staff)` (staff_required / invalid_assignee; staff without orders.manage only themselves); `admin_mark_ready(order, courier)` (delivery / partner: courier_required, rings the courier "Ready for pickup", delivery_event `ready`; own-shop pickup → ready_for_pickup); `admin_update_order_status` by hand only: cancel, confirmed→processing with a staff member, own-shop pickup ready/collected; `courier_pick_up` needs ready_at (order_not_ready); `courier_deliveries` / `partner_orders` show the customer's phone (+ `ready`); late "not picked up" counted from ready. New errors staff_required, courier_required, order_not_ready.
- App: order page right column = one **Order progress** panel (`orders/[id]/order-progress.tsx`) replacing Update status / Courier / Assigned staff; actions `startPreparing`, `markReady`; shared stages (`delivery-stage.ts`) in orders list, order page, customer page; courier app "Being prepared" until packed; Business app phone in all stages.
- Tests: db 20_checkout, 96_customer_emails, 99zzx_kpis, courier tests (packed before pickup), 99zzzk (+5); e2e admin, courier (55), partner (36).
- All 44 browser suites (emails / telegram-feed updated to the new steps), unit and db tests pass.
- ✅ 0080 applied in production (owner confirmed 2026-12-01).

## Grafana monitoring (requested 2026-11-27)

- Migration **0077** `20261127000077_metrics.sql`: `public.metrics_snapshot()` (service role only): totals only.
- App: `/api/metrics` (Prometheus text; exists only when `METRICS_TOKEN` is set; Bearer or Basic auth with constant-time check; wrong tokens rate-limited per IP; secret key only after checks), `src/lib/monitoring/prometheus.ts`; optional env `METRICS_TOKEN`.
- Owner guide **docs/GRAFANA.md** (token, Vercel, Grafana Cloud Metrics Endpoint, dashboard import, alert rules, optional Supabase integration); dashboard **docs/grafana/abiye-dashboard.json** (36 panels).
- Tests: unit `prometheus.test.ts`, db `99zzzm_metrics_test.sql`, e2e `metrics.smoke.cjs` (8).
- Migration **0078** `20261127000078_grafana_alerts.sql`: setting `monitoring.grafana_alerts` + `admin_set_grafana_alerts`; `telegram_filter` drops the website's delivery_alert / delivery_pin_alert / document_expiry / low_stock / out_of_stock when on. Admin → Notifications switch. Alert rules file **docs/grafana/abiye-alert-rules.yaml** (20 rules) + Telegram contact point / message template / switch-over in docs/GRAFANA.md.
- Tests: all 44 browser suites, 188 unit tests and db tests pass.
- Migration **0079** `20261127000079_metrics_token.sql`: Super Admin creates the Grafana token in Admin → Notifications (shown once; only sha256 stored via `admin_set_metrics_token`); `/api/metrics` checks it with `metrics_snapshot_for(token)` (publishable key, after a per-IP limit) when no `METRICS_TOKEN` env (owner hit Vercel's variable limit). e2e `metrics.smoke.cjs` (12).
- ✅ 0077–0079 applied; token created; Grafana Cloud Metrics Endpoint connected (2026-12-01, URL must be https://www.abiye.site/api/metrics — the bare domain redirects). ⏳ Owner: import dashboard + alert rules, Telegram contact point, then tick the switch.

## Yellow "action needed" markers (requested 2026-11-25)

- Admin menu: every section with something waiting gets a yellow left bar and a yellow count (tooltip says what; Security stays red). New sections counted: Account approvals, Couriers & delivery (paid orders without a courier), Delivery monitor (late + locked), Documents & vehicles (expiring ≤30 days), Partner shops (staff not linked). Dashboard: yellow "Needs your action" box. A yellow pop-up appears when a section gets new items (menu refreshes every minute). Icons for the newer sections. No migration.
- Tests: e2e `documents.smoke.cjs` (11). Fix: delivery-monitor tick made its signed-in client inside after() (cookies not allowed there) — it failed silently on admin pages and could crash the Staff page; now created before after(). All 43 browser suites, unit and db tests pass.

## Documents & vehicles + RLS check (requested 2026-11-25)

- Migration **0076** `20261125000076_documents_vehicles.sql`: permission `documents.manage` (Super Admin); `vehicles` (register; rider can read own), `documents` (employee or vehicle, file in private bucket `staff-documents`, storage read policy for documents.manage); `admin_save_vehicle`, `admin_add_document` (path must be in that person's / vehicle's folder), `admin_delete_document` (returns path), `private.expiring_items` + `admin_expiring`; `delivery_monitor_scan` also enqueues `document_expiry` (security group, once per item/date); upload_scans source `staff_document`.
- App: Admin → **Documents & vehicles** (Employees, Vehicles, Expiring, Add vehicle) + employee and vehicle pages (`src/app/admin/(panel)/documents/*`), `src/lib/admin/document-actions.ts` (content check, virus scan, secret-key upload after checks).
- RLS answer: all 54 public tables already have RLS; new db guard test (every public table RLS on, anon read-only).
- Tests: db `99zzzl_documents_vehicles_test.sql` (15); e2e `documents.smoke.cjs` (9). All 43 browser suites, unit and db tests pass.
- ⏳ Owner: apply 0076.

## Courier flow linked end to end (requested 2026-11-25)

- Migration **0075** `20261125000075_auto_assign_cancel_flow.sql`: `private.assign_courier` (core, used by admin / auto / take); trigger `orders_auto_assign` (payment_status → verified: `private.auto_assign_courier` — least busy on duty for the order's zone, never a decliner; none → `open` delivery_event + 'available' notifications); setting `courier.auto_assign` + `admin_set_auto_assign`, `admin_auto_assign_courier`; `courier_available()` + `courier_take()`; `courier_decline` re-assigns / re-opens; `courier_deliveries` + `partner_orders` show office cancellations (`cancel_note`); `admin_update_order_status`: cancel also from out_for_delivery / ready_for_pickup (courier notified, delivery_event `cancelled`), no manual on-the-way / at-shop / completed for courier-run orders, take back resets the hand-over. Notification kinds `available`, `cancelled`.
- App: Verify message names the courier; Dispatch auto-assign switch; courier "Open deliveries" + Take it + cancelled cards; Business app cancelled cards; admin order page stage + no manual skips (`src/lib/orders/delivery-stage.ts`); customer order page stage.
- Tests: db `99zzzk_auto_assign_cancel_test.sql` (16), `20_checkout_payment_test.sql` updated; e2e `partner.smoke.cjs` (35), `courier.smoke.cjs` (53). All 42 browser suites, unit and db tests pass.
- ⏳ Owner: apply 0075.

## Courier / Business app privacy + delivery monitor (requested 2026-11-25)

- Migration **0074** `20261125000074_delivery_monitor.sql`: `courier_deliveries` / `partner_orders` without products or prices (order number + customer name; phone / address only while needed); trigger `orders_wrong_pin` logs every wrong PIN (`pin_wrong`) and sends `delivery_pin_alert` (security group) at the Nth try (setting `wrong_pin_alert`, default 3); `private.delivery_overdue()` + `delivery_monitor_scan()` → `delivery_alert` (orders group, deduped per order/kind/step); `public.delivery_monitor_tick()` (staff or service role, at most every 5 min); `admin_delivery_monitor()`, `admin_set_delivery_monitor()`; settings key `delivery_monitor`.
- App: tick after admin / courier / Business layouts and in the daily notifications cron; Admin → **Delivery monitor** (Now, Couriers & shop staff, App log, Alert settings); Telegram formats for both alerts.
- Tests: db `99zzzj_delivery_monitor_test.sql` (14), `99zzzi` updated; unit telegram format; e2e `partner.smoke.cjs` (30). All 42 browser suites, unit and db tests pass.
- ✅ 0074 applied in production (owner confirmed 2026-11-25).

## Payment details for staff (requested 2026-11-25)

- Payment review page (Admin → Payments → a payment) and the Telegram payment alerts (waiting / resubmitted / verified) list every product with quantity, unit and line price, subtotal, delivery fee (city, partner shop, % off the full city price), promo code discount and total — read fresh from the order (`src/lib/orders/breakdown.ts`). A receipt with a message too long for a photo caption is sent as a file, then the full message.
- No Telegram alert for a waiting payment = the "Also alert order payments waiting for approval" switch (Admin → Notifications → Telegram activity feed) is off by default; approved payments are always sent.

## Phase 2: partner shops — Abiye Business app (requested 2026-11-24)

- Migration **0073** `20261124000073_partner_shops.sql`: permission set **Partner shop** (`partner.own`) + `partners.manage` (Super Admin); `partner_shops`, `partner_staff`, `partner_earnings`, `partner_payouts` (RLS: own shop or partners.manage); orders `partner_shop_id`, `partner_snapshot`, hand-over PINs (`handoff_courier_code` / `handoff_shop_code`, `handoff_*_at`, `handoff_tries`, `at_shop_at`); `create_order` accepts `fulfillment.partner_shop_id` (pickup, city price + discount); `admin_assign_courier` / `admin_dispatch_orders` include partner orders; `courier_deliveries` shows the shop (not the customer); `courier_handoff` + `partner_receive` (both PINs → ready_for_pickup, courier earns), `partner_hand_over` (customer PIN → completed, shop earns handling fee); `partner_orders`, `partner_me`; admin `admin_partner_shops`, `admin_save_partner_shop`, `admin_partner_staff`, `admin_set_partner_staff`, `admin_pay_partner`, `admin_partner_orders` + export kind `partner_orders`; reset clears partner earnings/payouts. New errors `handoff_locked`, `invalid_pickup_point`.
- App: optional 5th address `BUSINESS_HOST` (until set, partner staff use the courier address); `/business` app (Orders, Earnings, My shop, installable "Abiye Business"); courier hand-over UI; checkout "Pick up at a partner shop" with full shop details; order page shop + pickup PIN; emails (on the way to the shop / ready at the shop with PIN); Admin → **Partner shops** (shops, staff, add, Excel) + shop page (details, open orders, pay); dispatch and order page show the partner shop / hand-over status.
- Tests: db `99zzzi_partner_shops_test.sql` (35 checks), unit `hosts.test.ts`, e2e `partner.smoke.cjs` (27 checks). All 42 browser suites, unit tests and db tests pass.
- ✅ 0073 applied in production (owner confirmed 2026-11-24). ⏳ Owner: add `business.abiye.site` (domain, Supabase redirect URL, `BUSINESS_HOST`) — see DEPLOYMENT.md §6b-1.

## Couriers & staff phase 1 (requested 2026-11-24)

- Migration **0071** `20261124000071_couriers_staff_phase1.sql`: no Telegram for duty changes (audit entity `courier`); vehicle set by admin (on_foot / bicycle / motorcycle / car; motorcycle & car require make, model, plate, insurance, licence); `staff_hr` (Fayda, passport optional, emergency contact…; staff.manage; values never logged); ~85 Ethiopian cities as inactive delivery zones; couriers go on duty for chosen cities (`courier_set_duty(on, zone_ids)`); `delivery_discounts` steps (Super Admin) applied in `create_order` (order keeps `delivery_fee_full_etb`); courier earns the full city price; `courier_decline` (back to dispatch, off duty); `app-sounds` bucket + ringtone; `admin_courier_orders` + export kind `courier_orders`.
- App: courier duty page (cities), ringer (20 s refresh, ringtone or built-in, vibrate), decline, phone-only profile; admin Online now / Dispatch by city / Ringtone / Excel; courier vehicle & documents; Staff → HR details; checkout shows the delivery discount; CSP media-src allows the storage address.
- Tests: db `99zzzh_courier_earnings_test.sql` (rewritten), unit `money-pricing.test.ts`, e2e `courier.smoke.cjs` (52 checks). Seed: sample cities replace the inactive copies.
- ✅ 0071 applied in production (owner confirmed 2026-11-24).
- Migration **0072** `20261124000072_delivery_discount_by_amount.sql`: delivery discount steps are now by purchase amount (`{min_amount_etb, percent}`, products + printing before promo), `private.delivery_discount_pct_for_amount`; old item-count steps cleared/ignored. ✅ applied in production (owner confirmed 2026-11-24).

## Customer approval, courier app v2, Couriers & delivery (requested 2026-11-24)

- **Approval** (migration **0069** `20261124000069_customer_approval.sql`): `customer_accounts.approval_status` (existing approved, new pending); `private.assert_confirmed_user` refuses pending (`account_pending`) → no orders / printing / top-ups / reviews / stock alerts; support allowed. Permission `customers.approve`; Admin → **Account approvals**: approve (email) / reject with reason (email sent directly, email blocked, account deleted). Security group alert `account_pending`. Shop notice on every page. Invited customers approved at once (`approve_invited_customer`, service role). Test helpers approve test customers.
- **Courier app v2 + admin** (migration **0070** `20261124000070_courier_earnings.sql`): `courier_profiles` (phone, vehicle, plate, own fee, on duty), fixed fee per delivery (`website_settings.courier`, default 100 ETB), `courier_earnings` (one per delivered order), `courier_payouts` (Mark as paid), `courier_notifications`; courier tabs Deliveries / Earnings / Notifications / Profile + on-duty switch; Admin → **Couriers & delivery** (Dispatch, Couriers, Fee) + courier page (details, own fee, unpaid → Mark as paid, payments). Permission `couriers.manage` (Super Admin).
- Tests: db `99zzzg_customer_approval_test.sql`, `99zzzh_courier_earnings_test.sql`; e2e `approval.smoke.cjs`, `courier.smoke.cjs`, `account.smoke.cjs`.
- ✅ 0069 and 0070 applied in production (owner confirmed 2026-11-24).

## Domain move fantaf.xyz → abiye.site (requested 2026-11-24)

- No code change needed (all addresses come from `APP_URL` and `*_HOST`); docs, comments and tests renamed to abiye.site. Owner checklist: **docs/DOMAIN-MOVE.md** (Vercel domains + DNS, Resend domain, Supabase URLs, env switch, old addresses redirected, checks).
- ✅ Owner moved to abiye.site (domains, Resend, Supabase URLs, env, redeploy) — 2026-11-24. Resend: new API key for abiye.site (the old key was limited to fantaf.xyz → HTTP 403); failed emails retried and sent. Remaining: old fantaf.xyz addresses set to redirect (step 5) and the remaining checks (step 6).

## Current status

| Phase | Status |
|---|---|
| 1 — Planning & foundation | ✅ Complete (2026-11-18) |
| 2 — Customer storefront | ✅ Complete (2026-11-18) |
| 3 — Checkout & bank transfer | ✅ Complete (2026-11-19) |
| 4 — Admin dashboard | ✅ Complete (2026-11-19) |
| 5 — Printing services | ✅ Complete (2026-11-19) |
| 6 — Telegram integration | ✅ Complete (2026-11-19) |
| 7 — Finalization & deployment | ✅ Complete (2026-11-19) — owner go-live checklist: docs/GO-LIVE.md |

## Phase 1 — what exists and is verified

**Database** (`supabase/migrations/`, 9 migrations) — verified by `npm run test:db` (142 assertions, real PostgreSQL 16 with Supabase emulation):
- Full schema: RBAC, catalog, inventory history, customers, orders, payments, printing, settings, banks, delivery zones, promotions, banners, outbox, audit log, rate limits.
- RLS on every table, explicit grants only, column-level grants on products.
- Transactional functions: `create_order`, `submit_payment`, `create_printing_job`, `expire_unpaid_orders`, `claim_notifications`/`complete_notification`, `check_rate_limit`, all `admin_*` functions, `bootstrap_super_admin`.
- Storage buckets + policies (product-images, site-assets public; payment-receipts, printing-files private).
- Sample seed (`supabase/seed.sql`), clearly marked `[SAMPLE]`, fake bank details.

**App foundation** — verified by `npm test` (65 tests), lint, typecheck, `npm run build`, and a browser render check:
- `src/lib/env.ts` (lazy Zod-validated server env), Supabase clients (`server`, `admin`, `browser`), `src/proxy.ts` (session refresh, fail-closed `/admin` gate).
- `src/lib/auth/` permission constants, `getAdminContext` / `requireAdmin` / `requirePermission` (untested against live Supabase yet — Phase 4).
- Domain libs: phone normalization, santim money math, cart + printing price mirrors, tokens/tracking codes, upload magic-byte validation, checkout/payment/settings Zod schemas, DB error-code mapping.
- i18n (next-intl, cookie/Accept-Language, en + am catalogs), design tokens, Inter + Noto Sans Ethiopic, shadcn/ui base components, `StatusBadge`.
- Security headers (HSTS, frame deny, nosniff, referrer, permissions policy).

## Phase 2 — storefront (verified)

Verified against a **real local Supabase stack** (`npx supabase start`, Docker): all migrations apply, all 145 SQL assertions pass there too, and a 40-check browser smoke test passes (`npm run test:smoke`).

- Pages: `/`, `/shop`, `/cosmetics`, `/electronics`, `/products/[slug]`, `/cart`, `/printing` (live price list; online ordering is Phase 5), `/about`, `/contact`, `/privacy`, `/terms` (DRAFT legal text, EN + AM), 404, error boundary, `sitemap.xml`, `robots.txt`.
- Header (logo/name from settings, nav, search, language switch, cart count), mobile slide-out menu, footer from settings.
- Homepage fully driven by DB: hero text/image, banners, featured products, sale products + homepage promotions, why-us, contact.
- Catalog: department + subcategory filters, search in English and Amharic (sanitized against PostgREST filter injection), sort by newest/price/name, in-stock filter, pagination — all URL-based (works without JS).
- Product page: gallery, sale price + savings, stock state, quantity, add to basket, related products, JSON-LD.
- Cart: localStorage (ids + quantities only), live prices/stock re-read from the server, delivery/pickup + city fee, free-delivery threshold, over-stock lines block checkout with a one-tap fix, cross-tab sync.
- Migration `0010`: `effective_price_etb` generated column (sortable by anon) replacing the computed-field function; **fixed `product_images.storage_path` check** (PostgreSQL regex max repetition is 255, the old check failed every insert).
- Dev tooling: `npm run db:types`, `npm run dev:sample-images` (labelled SAMPLE images, refuses non-local projects).
- Known: the cart's “Proceed to checkout” goes to `/checkout`, built in Phase 3.

## Phase 3 — checkout & bank transfer (verified)

Verified with `npm run test:smoke:checkout` (37 browser checks against local Supabase) plus all previous suites.

- `/checkout`: contact + delivery/pickup form, live summary, server action `placeOrder` → Zod → rate limits (IP 10/10 min, phone 5/10 min) → `create_order`. Idempotency key per attempt (sessionStorage) so double-submits never create two orders. Field-level translated errors; stock problems link back to the basket.
- Order access: 256-bit token in an httpOnly cookie (`ord_<id>`, 60 days) for the buying browser + private link `?t=` for other devices. The order URL itself never carries the token; `/order-success/*` sends `Referrer-Policy: no-referrer` and `no-store`.
- `/order-success/[orderId]`: bank details snapshotted on the order, exact amount, copy buttons, payment deadline (Addis Ababa time), numbered instructions, tracking code (shown to the buying browser), private link, status banners (pending / rejected with reason / confirmed / expired / cancelled), order history, items & totals.
- Receipt upload: server issues a one-time signed upload URL to `payment-receipts/orders/<id>/<uuid>.<ext>` → browser uploads directly to Storage → server downloads, checks magic bytes vs. extension, size, SHA-256 → `submit_payment`. Anything failing verification or the DB call is deleted. Receipts are never publicly reachable.
- `/track-order`: order number + tracking code, rate-limited (IP 10/15 min, order 5/15 min), returns status/items/total/history only — no name, phone or address.
- `/api/cron/expire-orders` (Bearer `CRON_SECRET`, constant-time) + `vercel.json` daily cron; checkout also expires overdue orders opportunistically so stock frees up between cron runs.
- New error codes: `invalid_reference`, `upload_too_large`, `upload_invalid_type`, `upload_failed` (EN + AM).
- Fixed: React 19 form reset cleared the tracking form; mobile overflow on the order page; missing terms link; lint failure in the Phase 2 smoke script (`.cjs` override).

## Phase 4 — admin dashboard (verified)

Verified with `npm run test:smoke:admin` (50 browser checks across Super Admin, Manager and Staff sessions), plus 161 SQL assertions, 97 unit tests and the storefront/checkout suites.

- `/admin/login` (generic errors, rate-limited per IP + email, non-staff accounts signed straight out, `?next` restricted to same-site `/admin` paths), sign-out, `/admin/account` password change.
- Shell: sidebar filtered by permission, order search, pending-payment badge, mobile menu. The layout is presentation only — every page calls `requirePermission()` and every action re-checks; RLS applies to all queries (user-session client).
- Dashboard: `admin_dashboard_stats()` (migration 0012) — revenue only with `analytics.view`, staff counts only assigned orders; 14-day bar chart (validated `--chart-1` colour, tooltips, screen-reader table); recent orders.
- Orders: list (status filter, search by order no./phone/name, pagination), detail with receipts via 5-minute signed URLs, verify/reject, state-machine buttons, cancel with reason (+ paid-order warning), assignment, internal notes, merged history.
- Payments queue: to verify / verified / rejected, receipt preview, flags reused transaction references.
- Products: list/filter, create/edit (EN + AM), images (browser → Storage, server verifies content, main image), archive/restore, delete only if never ordered.
- Categories, Inventory (adjust with reason, low/out filter, movement history), Customers (list/search, detail with orders & addresses).
- Staff: create accounts with one-time temporary password, change role, remove access (immediate), reset password; profile grant via `admin_create_staff_profile()` (migration 0013, audited).
- Settings: business/contact/hours/social, logo & hero image, homepage texts, delivery (pickup/delivery toggles, free-delivery threshold, payment window, cities & fees), bank accounts (Super Admin only), printing settings.
- `npm run admin:create -- --email … --name "…"` creates the first Super Admin (hidden prompt / ADMIN_PASSWORD / generated once).
- Fixed along the way: React form auto-reset wiping admin input on validation errors; success toast lost when the action removed its own form; `db:types` script silently writing an empty file; mobile overflow on the dashboard.

Local dev admin: `owner@abiye.local` / `LocalDevOwner2026` (local Docker database only — never used anywhere else).

## Phase 5 — printing services (verified)

Verified with `npm run test:smoke:printing` (37 browser checks) plus all other suites (storefront 40, checkout 37, admin 50), 168 SQL assertions and 101 unit tests.

- `/printing`: live price list + online order form (PDF, DOCX, JPG, PNG; up to 10 files; size limit from settings ≤ 25 MB). Instant estimate in the browser (pdf-lib loaded on demand); the server's page count is authoritative.
- Upload flow: signed upload URLs to `printing-files/jobs/<jobId>/` → server re-downloads every file, checks content type vs. extension and size, counts PDF pages (`src/lib/printing/page-count.ts`), images = 1 page, DOCX → staff quote → `create_printing_job`. Any failure deletes all of the job's files.
- `/printing/jobs/[jobId]` (token cookie or private link, no-referrer): status, price breakdown or "preparing your quote", add to basket, link to its order, files + retention date, progress.
- Basket/checkout carry printing jobs (`{ type: "printing", printingJobId, accessToken }`), re-validated on the server; non-payable jobs block checkout. Payment moves jobs to Payment verification → Printing automatically.
- Admin `/admin/printing`: tabs (needs action / waiting / done), nav badge, job page with 5-minute signed downloads, quote form (pages → price list, or manual total), ready / collected / back-to-printing / cancel, delete files now (blocked while in production). `/admin/printing/prices` editor (`printing.pricing`).
- Retention: migration 0014 (`printing_files_due_for_deletion`, `mark_printing_files_deleted`, `admin_mark_printing_files_deleted`, paper-size check) + `/api/cron/printing-retention` (daily in `vercel.json`). Files are never deleted while a job is being paid for or produced.
- Secret-key Supabase client is now typed with the database schema.

## Phase 6 — Telegram (verified)

Verified with `npm run test:smoke:telegram` (31 checks against a mock Telegram Bot API; the test starts its own app on :3101) plus all other suites.

- `src/lib/telegram/format.ts`: HTML-escaped message builders for new order (the required layout), payment resubmitted (+ reused-reference warning), printing request (priced / needs quote), payment verified / rejected, order cancelled (+ refund warning), test message; admin deep links.
- `client.ts`: sendMessage / sendPhoto / sendDocument, 20 s timeout, error classes (retry, rate-limited, permanent); token never logged.
- `dispatch.ts`: claim (SKIP LOCKED) → send → complete; receipt sent as photo (PDF/large → document) in ONE call with the text as caption so retries cannot duplicate text; stops a batch on 429; `dispatchSoon()` uses `after()` so alerts go out right after the customer/admin request.
- Wired into: payment proof submitted, printing request, payment verified/rejected, order cancelled.
- `/api/cron/notifications` safety net (daily on Hobby — see DEPLOYMENT §4 for faster options).
- `/admin/notifications` (settings.manage): configured status, send test message, recent queue with errors, Retry for failed/dead (migration 0015: `admin_notifications`, `admin_retry_notification`, `admin_queue_test_notification`).
- Verified: alert arrives without cron; photo + caption content; HTML injection escaped; outage → retry with backoff → delivered once; 429 handling; 3 parallel workers send 6 messages exactly once; admin test/retry; rejection & cancellation alerts; token never in DB or logs.

## Pre-launch additions (requested 2026-11-19) — verified

Verified with `npm run test:smoke:account` (44 checks incl. real confirmation/reset emails via the local mail catcher) and all other suites updated for sign-in (storefront 40, checkout 37, admin 50, printing 37, Telegram 31), 199 SQL assertions, 129 unit tests.

- **Customer accounts (email + password, confirmed by email)** — owner's choice. Pages: `/account` (my orders, my printing jobs, name/phone), `/account/login`, `/account/signup` (must accept terms & privacy), `/account/forgot-password`, `/account/reset-password`; `/auth/confirm` handles email links (token_hash, works cross-device). Header account icon.
- **Only signed-in customers can order**: checkout and printing require sign-in (redirect with safe `next`); enforced in the server actions AND the database (migration 0016: `create_order_for_user` / `create_printing_job_for_user`, base functions revoked from service_role, BEFORE INSERT trigger refuses orders/jobs without a confirmed user). Orders/jobs record `user_id`; customers read only their own (RLS); owners can open/pay their orders from any device.
- Checkout: prefilled from the account, "I agree to the terms" required (also checked server-side), phone/name saved back to the account.
- **Bank details on the shop**: Contact page "How to pay" (all active accounts, copy buttons) + primary account in the footer — from admin Settings → Bank accounts.
- **Social / contact links**: phone, email (e.g. Gmail), WhatsApp, Telegram, Instagram, TikTok, Facebook — brand icons in the footer and cards on Contact; edited in admin Settings (https-only links).
- **Terms & privacy editable in admin** (Settings → Terms & privacy, EN + AM, "approved" switch hides the draft banner); rendered as plain text only.
- Local dev: sign-ups + email confirmation on, local mail catcher on :54324 (dev:up no longer excludes it).
- **Production TODO for the owner**: configure SMTP + email templates + URL configuration in Supabase (docs/DEPLOYMENT.md §2b).

## Staff change-password page (requested 2026-11-23)

- `/admin/password` on the staff, operations and courier addresses (not on the customer address), linked under the sign-in form: email → current password → **authenticator code** (so a stolen password alone cannot change it) → new password twice → Save → Done; signed out everywhere afterwards. Wrong-address accounts refused; rate-limited; failures are security events (`src/lib/auth/password-change.ts`). No database change.
- Tests: e2e `courier.smoke.cjs` (wrong code refused, Done, other session signed out, old password refused, new one works).

## Courier app installable on phones (requested 2026-11-23)

- Courier address: own manifest ("Abiye Courier", start `/courier`, scope `/` so sign-in stays in the app, maskable icon), iPhone home-screen name per address (`src/lib/security/app-meta.ts`), offline page allowed on every address, "Install the courier app" card (`CourierInstallCard`; Android prompt / iPhone steps; hidden once installed), app opens counted (App installs). Staff/Super Admin addresses install as "Abiye OCS" / "Abiye Operations".

## Separate addresses + courier app (requested 2026-11-23)

- **Addresses** (`src/lib/security/hosts.ts`, proxy, guards, sign-in): `fantaf.xyz` customers · `ocs.fantaf.xyz` managers/staff · `operations.fantaf.xyz` Super Admin only · `courier.fantaf.xyz` couriers only. Switched on only when `CUSTOMER_HOST`, `STAFF_HOST`, `SUPER_ADMIN_HOST`, `COURIER_HOST` are all set in Vercel. Wrong-address sign-in refused + security event; every admin request re-checked; per-address app manifest; Telegram admin links use ocs / operations. Docs: DEPLOYMENT.md §6a.
- **Courier** (migration **0068** `20261123000068_courier.sql`): permission set Courier (`deliveries.own`); admin assigns delivery orders (order page → Courier); 4-digit delivery code for the customer (order page + "on its way" email); courier app `/courier`: Picked up → Delivered (code) / Couldn't deliver (reason); 5 wrong codes lock; contact details only while open; Activity log + Telegram `delivery_update`; courier idle sign-out 30 min. Docs: §6b.
- Tests: db `99zzzf_courier_test.sql`, unit `hosts.test.ts`, e2e `courier.smoke.cjs` (own server with the split on, `*.fantaf.test`).
- Later: courier KPIs on the Performance dashboard; optional photo proof.
- ✅ 0068 applied; subdomains, Supabase redirect URLs and the four `*_HOST` variables set in production (owner confirmed 2026-11-23).

## Customer app tidy-up, About us editor, printing payment alert (requested 2026-11-23)

- Contact page: "How to pay" / bank accounts removed (shown at checkout and on the top-up page).
- Profile: Notifications row removed (it is in the side menu above Support & feedback).
- Header: no separate "Shop" link (Home has everything; search still uses /shop).
- **My orders** replaces Track order: each order has a **Track** button (its status page); side menu shows My orders only; `/track-order` redirects to My orders; the old track-by-number form and action were deleted.
- **About us** editable in Admin → Settings → About us (title, text with `## ` sections and `{name}`, show services / why-us); plain text only. Empty → standard description.
- **Printing payment receipt → orders & payments Telegram group always** ("🖨 PRINTING ORDER — PAYMENT TO VERIFY"), even with the pending-payment switch off; product orders follow the switch. Documents still go to the printing group only after approval.
- Migration **0067** `20261123000067_printing_payment_alert_about.sql`; tests `99zzzd_printing_payment_alert_test.sql`, unit format test, e2e account / checkout / member-id / storefront / wallet.
- ⏳ Owner: paste **0067** into the Supabase SQL Editor.

## Upload size vs the Cloudmersive plan (3.5 MB) (requested 2026-11-23)

- Limit = `CLOUDMERSIVE_MAX_MB` (Vercel, optional; default 3.5). Server refuses larger files before scanning with `scan_too_large` (clear message with the limit; not counted as an outage; nothing sent to Cloudmersive; HTTP 413 from Cloudmersive mapped the same way).
- Browser: `src/lib/upload/shrink-image.ts` makes large JPG/PNG photos smaller before upload (receipts → ≤ 1.5 MB JPG, max 2000 px; print images only when over the limit, max 3500 px, quality ≥ 0.8). Top-up, payment and printing forms show "Largest file: N MB".
- Tests: unit `virus-scan.test.ts` (too_large), e2e `wallet.smoke.cjs` (8 MB photo → 1.2 MB JPG accepted; 4 MB PDF → clear message, no scan, no outage alert).

## Virus-scan history in our own database (requested 2026-11-23)

- Every scan of a customer upload is kept in `upload_scans` (1 year): User ID, upload type, file type / size, fingerprint (sha256), result (clean / blocked / scanner unavailable), findings, scan time. Written only by the server; staff read-only; customers none.
- **Admin → Security → File scans**: list with counts, search by User ID / fingerprint / finding, result filter, dates.
- Payment, top-up and printing pages show **"Virus scan: clean (Cloudmersive, time)"** for their exact file (matched by fingerprint).
- Migration **0066** `20261123000066_upload_scan_history.sql`; tests `99zzzc_upload_scan_history_test.sql`, `wallet.smoke.cjs`.
- ✅ 0066 applied in production; first real scan recorded (clean, 0.7 s) — owner confirmed 2026-11-23.

## Virus scan of customer uploads — Cloudmersive (requested 2026-11-23)

- Payment receipts, wallet top-up receipts and printing documents: after the content-type check, every file goes to Cloudmersive's **advanced virus scan** (`src/lib/security/virus-scan.ts`, `upload-scan.ts`). Strict: no viruses, executables, scripts, macros, HTML, XXE, insecure deserialization, invalid files, **password-protected files** (owner's choice), only the expected format.
- Not clean → file deleted, customer told "failed our security check", security event `upload_blocked` (Security page + security Telegram, User ID + what was found; the account becomes high-risk).
- **Fails closed** (owner's choice): key missing / wrong, limit reached or outage → upload refused ("try again in a few minutes"), event `scan_unavailable`; Site health shows the scanner status.
- Env: `CLOUDMERSIVE_API_KEY` (Vercel, Sensitive). `CLOUDMERSIVE_API_BASE` only for tests. Tests use a local fake scanner: `node tests/e2e/fake-scanner.cjs` (port 4610) with `.env.local` `CLOUDMERSIVE_API_KEY=test-cloudmersive-key`, `CLOUDMERSIVE_API_BASE=http://127.0.0.1:4610` — start it before the browser tests.
- Migration **0065** `20261123000065_upload_virus_scan.sql`; tests: unit `virus-scan.test.ts`, db `99zzzb_upload_scan_test.sql`, e2e `wallet.smoke.cjs`. Docs: DEPLOYMENT.md §6b.
- ✅ 0065 applied in production and `CLOUDMERSIVE_API_KEY` added in Vercel (owner confirmed 2026-11-23).

## Promotion alerts (security group) and Excel copies through the queue (requested 2026-11-23)

- **Security Telegram group** gets every promotion change: created, changed (what changed), switched on / off, revoked (reason), brought back, deleted, code given to / removed from a customer (User ID, reason), and **code used** when the order is paid (User ID, order, original price, discount, price paid). Who acted = Action by User ID.
- **Every Excel download** → the file with an alert in the **receipts** group, now through the notification queue: the file waits in the private `excel-exports` bucket, is retried if Telegram fails (visible under Notifications), and is deleted from storage once sent. Needs the receipts bot set up in Vercel (`TELEGRAM_RECEIPTS_BOT_TOKEN`, `TELEGRAM_RECEIPTS_CHAT_ID`).
- Migration **0064** `20261123000064_promotion_alerts_excel_queue.sql`; tests `supabase/db-tests/99zzz_promotion_alerts_test.sql`, `tests/e2e/telegram-feed.smoke.cjs`, unit `telegram-format.test.ts`.
- ✅ 0063 and 0064 applied in production (owner confirmed 2026-11-23).

## Excel of promotion uses (requested 2026-11-23)

- **Promotions → Excel** (and Excel exports page → Promotion uses), Super Admin only: every order paid with a promo code whose payment was approved in the chosen dates — User ID, order, promo code, promotion, for whom, discount rule, items, products / delivery, **original price**, **discount**, **price after discount**, paid with, order status, ordered, payment approved, promotion now (active / off / revoked). Copied to the receipts Telegram group like every Excel.
- Migration **0063** `20261123000063_promotion_uses_export.sql` (`admin_promotion_uses`; export kind `promotions`).
- ✅ 0063 applied in production (owner confirmed 2026-11-23).

## Promotion rules: audience, once per customer, revoke / remove with a reason, Super Admin delete (requested 2026-11-23)

- **Who can use it:** Every customer, or Selected customers only (personal code, given by User ID or email). A personal code given to customers cannot be switched to "every customer".
- **Once per customer** for every code (database constraint). A use counts once the **payment is approved**: the personal code is marked used (with the order number) and disappears from the customer's My offers. An order waiting for payment holds it ("order waiting for payment"); a cancelled / expired / rejected order frees it.
- **Revoke** (anyone with Promotions) needs a reason: the code stops working at once, the reason is shown on the promotion and in the Activity log. Only the Super Admin can bring a revoked promotion back (tick Active and save).
- **Remove a code from a customer** needs a reason (recorded in the Activity log); not possible once used or while an order waiting for payment has it.
- **Delete:** Super Admin only (with two-step sign-in), only when never used and nobody holds it — remove it from its customers first. Old expired / cancelled orders no longer block the delete (fixes "used 0 / 1" but "was used in orders").
- Holders listed by User ID only. Help page updated (once per account; top-up reason "Top Up").
- Migration **0062** `20261123000062_promotion_rules.sql`; tests `supabase/db-tests/99zzy_promotion_rules_test.sql`, `tests/e2e/personal-promo.smoke.cjs`.
- ✅ 0062 applied in production (owner confirmed 2026-11-23).

## Top-up page, wallet at checkout, Excel for Super Admin only (requested 2026-11-23)

- Customer: **My balance → Top up** opens `/account/wallet/top-up` with Abiye's bank accounts (copy buttons), the steps (reason **"Top Up"**, type the **exact** amount, upload the receipt) and the request form.
- Checkout: pay with the balance or by bank transfer; when the balance is too small a **Top up** link is shown.
- Admin Wallet: one search (User ID, email/name on Balances; User ID, top-up number or reference on the top-up tabs); top-up lists show User ID and amount; **Excel** button for the Super Admin only.
- **Every Excel download is Super Admin only** (with two-step sign-in): all export routes check the role, Excel buttons are hidden for other roles, the Excel exports page is hidden, and `admin_log_export` refuses anyone else (migration **0061** `20261123000061_super_admin_exports.sql`, which also lets the balances search match a User ID).
- ✅ 0061 applied in production (owner confirmed 2026-11-23).

## Telegram alerts: User ID only, type, who acted, suggested action (requested 2026-11-23)

Migration **0060**: `notifications_outbox_telegram_enrich` (BEFORE INSERT, telegram) adds `user_id` (customer / account the alert is about — from order, printing job, top-up, ticket, audit entry, notification recipient or security email) and `by_user_id` (staff who acted — audit actor or decided_by).
- `buildMessage` (format.ts): line 2 "Service: … · Type: …", then "User ID" and "Action by User ID"; name / phone / email / "by name" lines are dropped (a security alert keeps the email tried when it is not an account); "👉 Suggested action" per type (`suggestedAction`) before the admin link. Excel export copies: "Action by User ID" + suggested action (`sendExportCopy` now takes the staff user id).
- Unit (telegram-format), SQL 99zzx, browser telegram / telegram-feed updated.

## Top-ups in Telegram at every step (requested 2026-11-23)

Migration **0059**: orders & payments group gets "💰 Top-up to verify" when the receipt is attached (always on — `pending_payments` now only covers order payments), "✅ TOP-UP APPROVED" (0058) and "❌ TOP-UP REJECTED" with the reason (`topup_rejected`). SQL 99zzx/99zzk + browser wallet.

## Customer app: side menu + Profile page with theme (requested 2026-11-23, reference screenshots)

No migration. Layout pattern from the owner's reference app, in Abiye's own colours and content (no copied name / logo / images).
- **Side menu** (`AccountMenu` in header-client.tsx, opened by the ☰ menu icon at the top left; rendered in a portal so the sticky header does not clip it; id `account-menu` kept): green header with initials avatar, name and "View profile" (signed out: Sign in / Create account); rows My balance, My orders, Track order, My offers, Notifications, Support & feedback, Help, About us, Contact; printing card at the bottom (when printing is on). Closes on navigation / Escape / backdrop.
- **Profile** (`/account/profile`): avatar, name, email, User ID; Personal details, **Theme** (Light / Dark / Auto = phone setting; cookie `theme`, applied by the root layout + `ThemeSync`), Notifications, Saved delivery address; App version (package.json), Privacy policy, Terms; Sign out. Linked from My account ("Profile").
- Root layout: Ethiopic font removed (English only).

## English only — Amharic removed (requested 2026-11-23)

No migration. The website, emails, phone notifications and Supabase auth emails are English only.
- `src/i18n/request.ts` always uses English (an old NEXT_LOCALE=am cookie or Amharic browser is ignored); the language switch and `setLocale` were removed. messages/am.json and the Amharic texts in content/ and the DB columns (*_am) stay but are not used.
- Emails: no Amharic section, no " / Amharic" in subjects or detail labels (`englishOnly`); push: always English. Auth templates (supabase/templates/*.html, config.toml subjects, DEPLOYMENT.md) English only — **the owner should re-paste the three templates and subjects in Supabase → Authentication → Emails**.
- Admin forms no longer show Amharic fields (products, categories, promotions, banners, cities, bank instructions, settings, services, legal texts); `formObject` fills any missing `*_am` with the English text, so required DB columns stay valid.
- Offline page English only.

## Approved top-ups announced in Telegram (reported 2026-11-23)

Migration **0058**: `wallet_topups_telegram_approved` → `topup_verified` ("✅ TOP-UP APPROVED": number, amount, reference, User ID, new balance, approved by) in the orders & payments group. Before, a top-up only reached Telegram as "waiting for approval" (off since 0057) or as the receipt file in the receipts group. SQL 99zzx + browser wallet check.

## Telegram only after approval; User ID numbers only (requested 2026-11-23)

Migration **0057**. SQL 99zzx/99zzk/99zzp/99zzv/99zzf updated (test helper switches the waiting-for-approval alerts on); browser push/telegram/telegram-feed updated; list tests match the bare number.
- **Printing documents → printing group only once the payment is approved** (job → printing; `stage: paid`), as before 0052. A rejected payment's documents are deleted without a Telegram copy.
- **Alerts for payments / top-ups waiting for approval** (`new_order`, `payment_resubmitted`, `wallet_topup`) are a switch, **off by default** (`telegram_feed.pending_payments`, Notifications → Telegram "Also alert payments and top-ups waiting for approval"; `admin_set_pending_payment_alerts`). Approved payments (`payment_verified`, receipts) are still sent; waiting ones show as red counts. `admin_set_telegram_feed` now merges instead of replacing.
- **User ID numbers only** in admin lists (`UserIdLink` shows just the number, aria-label "User ID …", links to the person); column headers "User ID"; KPI table and target picker show only the number.

## Orders exist only once paid; staff performance KPIs with targets (requested 2026-11-23)

Migration **0056**. SQL `99zzx_*` (+96/97 updated: no "order placed" email); browser `test:smoke:kpi` (new, 5), emails/wallet/printing updated.
- **Only accepted payments make an order** (customer and staff): no customer email / phone message for a checkout that is placed, expires or is cancelled before payment (`email_order_event`); the payment details stay on the checkout page. My orders lists paid orders only, with a small "Waiting for payment" box (checkouts in their 30 minutes / under review, printing requests waiting for a price or payment) so the customer can finish paying. Admin Orders list = payment verified / refunded (pending receipts are under Payments); Printing tabs: "To print / hand over" and "Needs a price" (no "payment to approve"). Dashboard counts accepted orders. Wallet page: a top-up appears once accepted (history); one being checked is a one-line notice; rejected ones are not listed (the customer is emailed the reason).
- **Staff performance** (`/admin/performance`, kpi.view: Super Admin + Manager; targets kpi.manage: Super Admin): `admin_staff_kpis(from, to)` per staff member — tickets resolved (status → resolved/closed by them), ticket resolution time, first reply time, replies, rating of their tickets, orders completed / order steps, payments approved / rejected + review time, top-ups approved / rejected, printing jobs completed, in-store sales (count + ETB). Targets (`kpi_targets`, per day / week / month, everyone or one person, audited) — counts scaled to the viewed dates, times are a maximum; % reached with green / amber / red. Excel (kind `kpi`, also on Excel exports).
- Fix: User ID lookups for long lists (Staff page with many accounts, users / customers exports) are done in batches (`memberIds`, `inBatches`) — before, a too-long request URL left them empty.

## Orders use the account's details; rating feedback everywhere (requested 2026-11-22)

Migration **0055**. SQL 99zzw extended; browser checkout/printing/telegram/exports-tickets updated (`fillIfEditable` test helper).
- **Name and phone come from the account** for every order and printing request (`accountContact`, src/lib/account/contact.ts): the server ignores the browser's values; only a value the account does not have yet is taken from the form and saved once (then locked). Checkout and printing forms show them read-only with a note.
- **Rating feedback**: `customer_rate_ticket` records stars + feedback in the activity log and sends `support_rating` (⭐ n/5 + feedback, User ID, who handled it) to the support Telegram group; the admin tickets list shows the feedback under the stars; Excel column "Rating feedback".

## Sign in on home, ticket rating / 24 h / 48 h, 30-minute orders, Excel exports page (requested 2026-11-22)

Migration **0054**. SQL `99zzw_*` (+98 export kinds); browser `test:smoke:exports-tickets` (new, 14); storefront/admin/help/reports updated. Full run: all 38 suites pass (idle-signout only flaky inside a full run, passes alone).
- **Home**: signed-out visitors see "Sign in" and "Create account".
- **Tickets**: customers see a closed ticket for 24 h after closing (RLS on tickets + messages; reply/rate refused after); `close_stale_tickets()` closes tickets waiting 48 h for the customer (system message + customer email) — called when the customer or admin support pages open and by the daily expire-orders cron. **Rating** 1–5 + comment (`customer_rate_ticket`, once, resolved/closed only): pop-up `RatePrompt` in the shop layout (dismissed per device via localStorage) and a rating box on the ticket page; admin list shows stars + average; detail shows the comment.
- **Orders**: `payment_window_minutes` (default 30, Couriers & delivery → Delivery settings "Payment window (minutes)") sets `payment_due_at` on insert (`orders_payment_window`); `create_order_for_user` runs `expire_unpaid_orders()` first, so stock of overdue unpaid orders goes to the next buyer. A basket never holds stock; `useCartDetails` removes sold-out / withdrawn products from the basket (and lowers quantities) with a notice on cart + checkout. Help texts use {minutes}.
- **Excel exports** (`/admin/exports`, menu item for anyone with an export permission): orders, payments (+top-ups), customers, products & stock, wallet (balances + top-ups), printing jobs, support tickets (with ratings), activity, notifications, signed-in users, everything. New kinds via `/admin/exports/download?kind=…` (support/customers/products/wallet/printing), recorded (`admin_log_export`) and copied to the receipts Telegram group. Support tickets page also has an Excel button. **Clear closed tickets** (`admin_clear_tickets`, support.manage) only within 30 minutes after exporting the same dates; activity and notifications clearing linked from the page.

## Rejected payment cancels the order, User IDs only in lists, users Excel, installs fix (requested 2026-11-22)

Migration **0053**. SQL tests 20 + 96 rewritten for the new rejection rule; browser support-sessions (25), checkout, admin, account, customers, member-id, search-permissions updated.
- **Rejected payment → order cancelled automatically** (`orders_cancel_on_rejection`: stock released, printing jobs cancelled → documents deleted after their Telegram copy). Customer gets ONE message (`customer_order_payment_rejected`, now "payment not verified — order cancelled"; `email_order_event` skips the following "cancelled"). Orders already in payment_rejected were cancelled by the migration. Order page shows the reason; resubmission no longer exists. Legal/help texts updated.
- **User ID only in lists** (`UserIdLink`, src/components/admin/user-id.tsx → `/admin/users/[memberId]`): Customers, Staff team / deleted / personal permissions, Signed-in users (all tabs), Support tickets, Activity log (who + account items), Wallet balances & top-up detail, Stalled checkouts (`memberIds()` helper). `/admin/users/[memberId]` (`admin_find_user`): customer → redirects to the customer page; staff → details + `SignInPanel` (last sign-in, signed in now + Sign out, app devices). Customer page header is now "User ID …" with the sign-in panel.
- **Excel export of users** (`/admin/users/export?tab=now|last|installs` + the page filters): User ID, name, email, phone, staff/customer, role, sex, date of birth + per-tab columns (signed in/last active/IP/device; last sign-in/created/now; device/first/last opened/opens). Recorded (`admin_log_export('users')`) and copied to the receipts Telegram group.
- **App installs fix**: the device is remembered only after the server confirms (`recordAppOpen` returns ok) — before, an open during the deploy-before-migration window was lost for the day; also counted when opened from the app icon (`?source=app`) or any app display mode.

## User ID (6 digits), signed-in users, app installs, printing on payment, Support tickets (requested 2026-11-22)

Migration **0052**. SQL `99zzv_*` (+ 30/99zzk/99zzp/99zzu updated; test stub auth.sessions gains not_after/refreshed_at/user_agent/ip); browser `test:smoke:support-sessions` (new, 22), member-id, printing, telegram, telegram-feed, profile-activity updated. Full run 37/37 (idle-signout flaky in full runs, passes alone).
- **User ID**: `member_id` is now 6 digits (100000–999999), labelled "User ID" everywhere. Activity log shows "User ID" of who did it and "Customer User ID" of whom it concerns (`private.subject_user`: order / payment / printing job / top-up / ticket / account); a 6-digit search lists everything by or about that person; also in the Excel export.
- **Signed-in users** (`/admin/users`, security.manage): Signed in now (`admin_signed_in_users`, from auth.sessions, with device) + **Sign out** (`admin_sign_out_user` deletes their sessions → tokens die at once via `session_alive`); Last sign-in for every account with From/To or "not signed in since" (`admin_last_sign_ins`).
- **App installs** (same page, customers.view): `app_installs` (device, account, platform, first/last opened, opens). `AppOpenPing` (shop + admin layouts) calls `recordAppOpen` once a day per device+account when running as the installed app or on `appinstalled`; server action validates + rate-limits, then `record_app_install` (service_role only).
- **Printing**: no staff alert for a new printing request (`printing_request` always filtered); documents go to the printing group when the payment is submitted (`stage: payment_submitted`) or paid by balance. Payment rejected on an order with printing → job + order cancelled (`orders_cancel_printing_on_rejection`), files due now (`printing_jobs_files_due_on_cancel`); `printing_files_due_for_deletion` waits until the Telegram copy is sent; `deleteDuePrintingFiles` (src/lib/printing/retention.ts) runs after every dispatchSoon and in the daily cron.
- **Support & feedback**: `/support` (signed-in only, profile menu): topic (order / payment / delivery need one of the customer's order numbers; printing / balance / product may give one; other needs a title), details 10–3000; My tickets; `/support/[id]` conversation + reply. Tables `support_tickets`, `support_ticket_messages` (RLS: own tickets, no internal notes; staff with support.view). RPCs `customer_create_ticket`, `customer_reply_ticket`, `admin_update_ticket`, `admin_support_tickets`. Admin `/admin/support` (tabs per status with counts, search incl. User ID, dates) and `/admin/support/[id]` (reply / internal note / status / assignee); red menu count of open tickets. Customer gets email + push (`customer_ticket_update`). Permissions support.view / support.manage (Super Admin + Manager by default). Telegram **support** group: `TELEGRAM_SUPPORT_BOT_TOKEN` / `TELEGRAM_SUPPORT_CHAT_ID` (Notifications → Support group test button).

## Member ID, sign-in for Track order, footer hidden for signed-in / app (requested 2026-11-21)

Migration **0051**. SQL `99zzu_*`; browser `test:smoke:member-id` (new, 8), checkout + account + storefront updated. Full browser run: 36/36 suites pass.
- **Member ID**: `customer_accounts.member_id` (unique, 6 chars from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`: no 0/O/1/I/L), for every account incl. staff; `private.new_member_id()`; trigger `customer_accounts_member_id` always generates it on insert and keeps it unchanged on update. Shown on My account, admin Customers list (searchable: `admin_customer_accounts` matches `member_id = upper(q)`), customer page header, Staff list. `getCustomerAccount` falls back if 0051 is not applied yet.
- **Track order needs sign-in**: page `requireCustomer`, in proxy SESSION_PATHS; action uses the customer's own session + `user_id` filter, order number only (no tracking code); rate-limited per account and IP. The tracking code is no longer shown after checkout (still generated/stored).
- **Footer**: Help / Contact grid hidden for signed-in customers and inside the installed app (`app:` variant = display-mode standalone).

## Search with dates, Excel copies to Telegram, permission sets (requested 2026-11-21)

Migration **0050**. SQL `99zzt_*`; unit (custom role keys); browser `test:smoke:search-permissions` (new, 9), telegram-feed (+ export copy).
- **Search with dates** (text + From / To, Warsaw days): Security → All events / Admin sign-ins (`admin_security_events(..., p_from, p_to, p_search)`, up to 1000), Notifications → Messages (`admin_notifications_search`, keeps the category sub-tabs), Activity log (`admin_activity_by_category(..., p_from, p_to)`, paging keeps the filters).
- **Excel exports → receipts Telegram group**: `sendExportCopy` (src/lib/telegram/export-copy.ts) sends the same .xlsx as a document after the response, from every export route (orders, payments, activity, notifications, sales report, full export); skipped when the receipts bot is not set up; never blocks the download.
- **Permission sets**: Staff → Permission sets: edit Manager / Staff / custom sets (name, description, permissions grouped by area), create new sets, delete unused custom ones (`admin_save_role`, `admin_delete_role`; `admin_roles.is_builtin`). Super Admin set always has everything. Team role pickers and Add staff use the sets from the database; context carries `role_name`.
- **Personal permissions**: Staff → Personal permissions: extra permissions for one person on top of their set (`profile_permissions`, `admin_set_member_permissions`, audited); `private.has_permission` and `my_admin_context` include them. "Manage staff" (staff.manage) can't be given to a set or a person (Super Admin only).

## In-store sales, clearing with an export first, clearing the reviewed list (requested 2026-11-21)

Migration **0049**. SQL `99zzs_*`; unit sales-report label; browser `test:smoke:instore-clear` (new, 11).
- **In-store sales** (Admin → In-store sales, orders.manage): counter form (products × quantity at today's price, optional discount, customer name / phone, note; paid by cash / mobile money / bank transfer) → `admin_create_instore_sale` (idempotent key): an order with `channel = 'in_store'`, paid + completed at once, `user_id` null (allowed for in-store), stock taken (`order_reserved` movements, so voiding releases it), walk-in customer `+251900000000`. Paused online services do not block the counter. "Void" → `admin_void_instore_sale` (stock back, refunded). Orders list marks them "In store"; dashboard / analytics count them as paid orders; sales report (`admin_sales_report`) shows in-store money by method and counts it in "Money in"; online bank totals exclude it.
- **Clear after export**: activity log (`admin_clear_audit_range`, any Warsaw days, audit.manage) and notifications (`admin_clear_notifications`, settings.manage, keeps waiting messages; new export `/admin/notifications/export` + `admin_notifications_export`) only when the same admin exported at least those days ("All areas") in the last 30 minutes (`private.exported_recently`). Clearing and export records are kept.
- **Recently reviewed**: "Clear" per entry and "Clear list" (`admin_clear_reviewed_list`, security.manage) hide entries (`security_reviews.hidden_at`); the review stays in force. Re-reviewing shows it again.

## Manage services, simpler footer, security alerts, Create account on the home page (requested 2026-11-21)

Migration **0048**. SQL `99zzr_*` (+ public settings count 9); browser `test:smoke:services` (new), security (blocked message).
- **Manage services** (Admin → Manage services, settings.manage): switches for Online shop (products), Printing, Wallet, Product reviews, New accounts + an optional customer message (EN / AM). Stored in public setting `services`; `private.service_on()`; triggers refuse: product / printing order lines, receipts for orders with a paused service, new printing jobs, top-ups, paying with balance (insert or switch to wallet), new reviews. Sign-ups paused in the app. Customers see "temporarily unavailable" (`ServiceNotice`) on shop / product / cart / checkout / printing / printing job / wallet / sign-up / review pages; Add to basket replaced. Delivery / pickup keep their switches (Couriers & delivery → Delivery settings). Error code `service_unavailable`.
- **Footer**: no shop name / tagline / bank details / Shop links / Track order / Contact link. Help (Help, About, Privacy, Terms) and the shop's contact details side by side (2 columns also on phones), social buttons, install app, ©.
- **Home**: "Create account" button in the hero for signed-out visitors (hidden while sign-ups are paused).
- **Security**: an active alert = any suspicious email (score > 0: a failed sign-in, wrong code, rate limit …) not blocked / reviewed, plus suspicious customers (`src/lib/admin/security-alerts.ts`; badge, Active alerts, red rows with "active alert" / "high risk"). Tabs show red counts (`SubTab.alert`). Blocked emails: customer and admin sign-in / sign-up refused with "You're not allowed …", no event, no Telegram alert.

## My orders page, date of birth & sex, idle sign-out fix, home without sub-category list (requested 2026-11-21)

Migration **0047**. SQL `99zzq_*`; unit `age.test.ts`; browser: idle-signout (+ reopened after 5 hours), storefront (Cosmetics → sub-categories).
- **Home**: the sub-category chips are gone; Cosmetics / Electronics / Printing tiles open the section, which lists its sub-categories.
- **My account = menu**: balance card on top, then tappable lines (each its own page): Personal details `/account/details`, My orders `/account/orders`, Phone notifications `/account/notifications` (when push is set up), My offers `/account/offers` (only when the customer has codes).
- **My orders**: My account shows a "My orders" card (count + "Show orders") → `/account/orders`: one tappable line per order (and printing job) → order page. Unpaid orders that expired or were cancelled are not listed; opening the page first closes overdue unpaid orders (`expire_unpaid_orders`, rate limited per customer; the daily cron does the rest).
- **Date of birth & sex**: `customer_accounts` / `profiles` (`date_of_birth`, `sex` female / male). Customers: optional at sign-up (metadata → `handle_new_user`), or once on My account, then locked like name / phone (10+ years). Staff edit them: customer Details → Change personal details; Staff → Personal details tab (`admin_update_staff_details`, Super Admin, 14+ years). Shown as "Female · 29 years".
- **Idle sign-out bug**: reopening the app after hours counted as activity (the page start / first tap refreshed the time) and the activity cookie expired after 24 h. Now: an expired period on load, tap, focus or page show signs out; activity / session cookies kept 30 days.

## Warsaw time, Gmail-only sign-ups, printing documents group, customers cancel unpaid orders (requested 2026-11-21)

Migration **0046**. SQL `99zzp_*`; unit tests for Warsaw time (winter / summer / switch day) and the printing message; browser: telegram-feed (printing bot), account (Gmail only), profile-activity (customer cancel).
- **Time = Europe/Warsaw** everywhere (summer time included): `src/lib/datetime.ts` (`APP_TIME_ZONE`, `zoneToday`, `zoneDayStartIso`, `wallClock`, `zoneStamp`, `toZoneInput` / `fromZoneInput`), next-intl time zone, emails, Telegram ("(Warsaw time)"), Excel (wall clock), date filters, and the SQL day boundaries of `admin_dashboard_stats`, `admin_analytics`, `admin_sales_report`, `feed_security_event`. Country stays Ethiopia (ETB, +251 phones, addresses).
- **Gmail only for new accounts**: `refuse_other_email_domains` trigger on auth.users (setting `signup_email_domains`, default gmail.com); sign-up form shows the rule and a clear error; admin invitations and new staff refused with a message. Existing accounts unaffected. Local seed allows the test domains (never run seed in production).
- **Printing group** (`TELEGRAM_PRINTING_BOT_TOKEN` / `TELEGRAM_PRINTING_CHAT_ID`): when a printing job moves to "printing" (payment approved, or paid with balance), each document is queued (`printing_document`, bucket printing-files) and sent as a file with its original name, print options, customer and hand-over. Nothing for unpaid jobs. Test button + "Printing documents" category on Notifications. Not set up → dropped after 2 days.
- **Customer cancels**: `customer_cancel_order` (owner only; awaiting payment / receipt waiting / rejected; not after approval): releases stock, cancels linked printing jobs, closes a waiting receipt ("Order cancelled by the customer"), recorded (`by: customer`). "Cancel order" (with optional reason) on the customer's order page.

## Admin tabs & scroll frames, paid-only orders and payment-only alerts, locked customer details (requested 2026-11-21)

Migration **0045**. SQL `99zzo_*` (+ older Telegram tests lift the filter per file to keep checking message contents; dashboard test counts paid orders).
- **Admin layout**: `SubTabs` (ui.tsx) — sub-sections left to right, pinned under the top bar (`sticky top-16`), links `?tab=` (level 2 = in-page category row). `Panel scroll` and `Frame` (fixed height, own scroll, optional search) for long content. Applied to: customer detail (Details · Orders · Activity · Wallet · Promo codes · Manage), notifications (Messages with category sub-tabs · Telegram groups & alerts · Customer emails & phone · Receipt archive), order detail (Items · Payment · History & notes; opens on Payment when a receipt waits), promotions (Promotions · New · Banners · New banner), staff (Team · Add · Roles · Deleted), inventory (All · Low · Recent movements), stalled checkouts (3 lists), analytics (Trends · Categories & status · Best sellers · Inventory & promos), product edit (Details · Images · Visibility; opens on Images after create), settings (Business · Contact & hours · Social media · …), plus wallet / payments / printing / security / reviews using the same tab bar. Sidebar and top bar stay in place.
- **Orders = paid**: admin Orders list shows orders with a receipt waiting for approval, verified or refunded (searching by number / phone still finds unpaid ones). Dashboard "Paid orders", recent orders and staff counts the same (`admin_dashboard_stats`); "Awaiting payment" card removed (Stalled checkouts has them). Printing: Needs action · Payment to approve · Completed (unpaid jobs not listed).
- **Telegram orders group = payments only** (`private.telegram_filter`): receipts / resubmissions / top-ups waiting for approval, payment verified, paid with balance, printing requests to quote (switch). Never: order placed / steps / cancelled / payment rejected / printing steps / copies of customer messages. Switches for those removed from the page.
- **Customer details locked**: `customer_details_lock` trigger keeps name and phone once set (customers can still add a missing one, and change delivery city / address); `refuse_self_email_change` on auth.users refuses email-change requests. Staff edit name / phone / email in Admin → Customers → Details → "Change personal details" (`updateCustomerDetails`: email via Auth admin API after the permission check, then `admin_update_customer_details` records old → new in the activity log).

## Ethiopia time labels, one-at-a-time security reviews, one device per account, push to the latest account (requested 2026-11-21) — verified

Migration **0044**. SQL `99zzn_*` (stub now has `auth.sessions`); browser suite `test:smoke:single-session` (10); security-review suite updated.
- **Time**: everything already used Ethiopia's time zone (Africa/Addis_Ababa, UTC+3). Labels now say "Ethiopia" — Telegram alerts and the receipt archive "(Ethiopia)", admin pages / Excel "Ethiopia time".
- **Security alerts**: no "Mark all as reviewed"; each email / customer alert is reviewed on its own (database refuses more than one per call).
- **One device per account**: after a completed sign-in (customer password; staff only after the two-step code; email confirmation link) the app calls Supabase sign-out "others", which deletes the account's other sessions. `private.session_alive()` (token's `session_id` must still be in `auth.sessions`) is part of `private.mfa_verified()` (so every staff permission) and `private.is_active_customer()`, so an ended session's still-valid token can do nothing. The proxy asks `session_is_current()` on session pages and sends the old browser to the login page with "signed in on another device" (`reason=elsewhere`).
- **Phone notifications**: a device belongs to the account that signed in on it most recently. `claim_push_device` (security definer) moves the device from any other account; after a customer sign-in the `abiye_push_claim` cookie makes `PushClaim` (shop layout) re-register an existing subscription for the new account. Signing out does not stop notifications (customers are often signed out by the 20-minute timer while waiting for their order).

## Shop: For women / men, profile menu, categories on the home page (requested 2026-11-21) — verified

Migration **0043** (`products.audience`: women / men / unisex, optional; anon can read it). SQL `99zzm_*`; storefront suite +9 checks.
- Admin product form: "For (optional)" — Everyone / Women / Men / Unisex.
- Shop lists (`/shop`, `/cosmetics`, `/electronics`): "For: Everyone · Women · Men" chips (`?for=`), shown when products in that list have it; unisex appears under both. Product cards show "For women / For men / Unisex"; product page shows "For".
- Header: no ☰ side menu any more. Top bar: logo, **Home** and **Shop** (Cosmetics / Electronics / Printing join them on wide screens; on phones they are on the home page), profile icon, basket. The profile icon opens My account, Track order, About, Contact, Help and the language switch.
- Home: "Shop by Category" moved right under the hero — compact Cosmetics / Electronics / Printing tiles plus one-tap sub-category chips (Perfumes, Smartphones …) linking to `/<department>?category=<slug>`. Hero shorter on phones.

## Payments & top-ups open one at a time; Super Admin deactivates / deletes staff (requested 2026-11-21) — verified

Migration **0042**. SQL `99zzl_staff_remove_test.sql`; browser suites admin (59), wallet (22), archive-pickup, printing, telegram, emails, payments-export updated for the new flow.
- **Payments and Wallet lists show only the number** (order number / top-up number), when it was sent, and either "Check carefully" (reused reference or receipt, changed total) or the decision. Clicking opens `/admin/payments/[id]` or `/admin/wallet/[id]` with the receipt, all details and Verify / Reject. Receipt links (5-minute signed URLs) are created only on the detail page. Lists hold up to 200 and are searchable.
- **Staff page**: Role column (change + Save), Access column with **Deactivate / Reactivate** (confirm; reversible), **Delete** column (confirm; permanent). Delete = `admin_remove_staff`: no access, `removed_at` / `removed_by` set, cannot be switched back on (`admin_set_staff_role` refuses), open orders / printing jobs unassigned, never the last active Super Admin, not yourself; recorded by the profiles audit trigger (activity log + Telegram admin feed). Then the server action blocks their sign-in (Auth ban). The profile row stays so history shows names; listed under "Deleted staff". Their email cannot be reused for a new account.

## Approvals-only orders group, stock & receipts bots, inactivity sign-out, long lists (requested 2026-11-21) — verified

Migration **0041**. Browser suites `test:smoke:telegram-feed` (23, four mock bots), `test:smoke:idle-signout` (11), `test:smoke:long-lists` (6); SQL `99zzk_*` (+ older Telegram tests switch order progress on explicitly).
- **Orders & payments group: approvals only by default** — receipts uploaded / resubmitted, top-ups to verify, printing requests to quote (switch). Order & printing progress, payment decisions, cancellations, balance payments: switch `order_progress` (off). Copies of customer messages: switch (now off). Filtering happens before queueing (`private.telegram_filter` trigger).
- **Stock group** `TELEGRAM_STOCK_BOT_TOKEN` / `TELEGRAM_STOCK_CHAT_ID`: low stock / sold out; staff stock emails removed (they went to every active staff member whose role manages inventory). Until set, stock alerts use the orders bot.
- **Receipts group** `TELEGRAM_RECEIPTS_BOT_TOKEN` / `TELEGRAM_RECEIPTS_CHAT_ID`: every verified / rejected receipt (file attached, with order/top-up, amount, reference, bank account, customer, decided by, reason) in addition to the email archive (`receipt_record`, queued with the decision). Routing `private.telegram_group`, claiming `claim_telegram_groups`. Test buttons per group (`admin_queue_group_test`).
- **Inactivity sign-out**: admin 8 min, customers 20 min (`src/lib/security/idle.ts`). Browser timer (`IdleSignOut`, real input only — programmatic scroll events ignored; shared across tabs through the `abiye_active` cookie; warning 1 min before with "Stay signed in") + proxy check on session pages (`abiye_sid` httpOnly cookie binds the activity time to the Supabase session id; new sign-in starts fresh). Login pages explain the sign-out; customers return to the page.
- **Long admin lists**: `Table scroll` → box of max 65% screen height scrolling on its own with sticky column titles + search filter ("x of y shown") on activity, customers, follow-up, inventory, notifications, orders, printing, products, security, wallet; stock movements list too (`Searchable`).

## Delivery asked once; no empty city list (reported 2026-11-21) — verified

- Basket no longer has its own delivery / city picker (it showed the choice twice and blocked "Proceed" until a city was picked). It shows the items total and "Delivery or pickup is chosen at checkout" (+ free-delivery threshold hint).
- Home delivery is offered (checkout, printing form) only when delivery is switched on **and** at least one delivery city is active; otherwise pickup only, pre-selected (`deliveryEnabled = delivery_enabled && zones.length > 0`).
- Owner action: add delivery cities in Admin → Settings → Delivery (production had none active).
- Tests updated: storefront (+ no-cities / with-cities checkout checks), printing (chooses pickup at checkout; cancels leftovers of interrupted runs). `scripts/dev-up.sh` now treats a docker/containerd pid file as stale unless that PID really is dockerd/containerd (PIDs are reused after a restart).

## Staff not listed under Customers (requested 2026-11-21) — verified

Migration **0040**: `admin_customer_accounts` excludes staff (profiles) everywhere (list, search, detail, wallet lookup); `is_staff` kept (always false). `admin_is_staff_account` lets `/admin/customers/<staff id>` redirect to `/admin/staff`. Customers page says staff are managed under Staff. SQL `99zzj_*`; customers browser suite updated (31). Also fixed a time-of-day flake in the analytics SQL test (used the UTC date; now Addis date).

## Personal discount codes sent to the customer (requested 2026-11-20) — verified

Migration **0039**. `npm run test:smoke:promo-send` (7; own app on :3106 with mock Resend), SQL `99zzi_*`, unit email case.
- Customer page → Personal promo codes → **Create & send a new code**: % (≤ 90) or ETB off, optional minimum order, valid 1–365 days, optional personal message, "Send it to the customer" (default on). `admin_create_personal_code` makes a unique `FIRSTNAME-XXXX` code (no 0/O/1/I), restricted to that customer, once, then assigns and notifies. Confirmed active customers only (not staff).
- Giving an existing personal promotion (customer page or Promotions page) now also sends it, with the same tick box and message (`admin_assign_promotion(..., p_notify, p_note)`; never sent twice).
- Message `customer_promo_gift`: bilingual email with the code, discount, minimum, expiry and note; phone notification opens My account → My offers (`/account#offers`). Sent immediately (`dispatchSoon`), and copied to the orders Telegram group (shows the code).

## Two Telegram groups, categories, security alerts dashboard (requested 2026-11-20) — verified

Migrations **0037** (two groups + order/printing progress + notifications channel) and **0038** (activity categories). Browser suites `test:smoke:telegram-feed` (17, two mock bots), `test:smoke:activity-categories` (8), `test:smoke:security-review` (17); SQL `99zzg_*`, `99zzh_*`.
- **Telegram groups**: orders & payments group = `TELEGRAM_BOT_TOKEN` / `TELEGRAM_ADMIN_CHAT_ID`; **security group** = `TELEGRAM_SECURITY_BOT_TOKEN` / `TELEGRAM_SECURITY_CHAT_ID` (optional; until set, security messages wait 24 h then are dropped). Routing by event (`private.is_security_message`: security_event, security_alert, admin_action, security_test); sender claims each group separately (`claim_telegram(p_security)`; `dispatchGroup`). Per-group test buttons.
- **Orders group now follows each order to pickup**: `order_placed` (deferred constraint trigger: only if still awaiting payment at commit, so balance-paid orders are not doubled), `order_status` (processing, ready for pickup, out for delivery, completed, expired — with who did it and note), `printing_status` (quoted, printing, ready, completed, cancelled); plus existing receipt-to-verify, verified/rejected, cancelled, wallet, stock, customer-message copies.
- **Notifications page**: both groups + feed switches; all messages grouped in expandable categories (Orders & printing, Payments & wallet, Stock, Security & admin, Customer messages; failed ones open automatically; "skipped" = expired feed messages, not counted as failures). `admin_notifications` now returns `channel`.
- **Activity log**: six clickable category cards with 30-day counts (Orders & printing, Payments & wallet, Customers, Products & catalog, Staff & settings, Security & data) via `private.activity_category`, `admin_activity_categories`, `admin_activity_by_category`; search stays inside the category.
- **Security → Active alerts** (default tab): high-risk emails (score ≥ 6, 7 days) and suspicious customers (30 days) not yet blocked / reviewed / deactivated, each with what happened and Block / Mark as reviewed (+ note); empty state when all actioned; "Recently reviewed" below. Old Overview = "Health & stats". Red Security badge = number of active alerts.

## Telegram activity feed (requested 2026-11-20) — verified

Migration **0036**. `npm run test:smoke:telegram-feed` (10 checks; own app on :3105 with mock Telegram + mock Resend), SQL `99zzf_*`, unit cases in `telegram-format.test.ts`.
- Every Telegram message now has a title line plus `Service: … · Event: …` (`describe()` in `src/lib/telegram/format.ts`), including the existing order/payment/printing/wallet/stock messages.
- **Security** (trigger on `security_events`): every event with what happened, email used, account (staff flag), network, device, details, Addis time. Same failure / email / network within 5 minutes → one message with "× N" (+ at most one follow-up); admin sign-ins always individual. **🚨 alert** once per email per day when its 24 h risk score (unreviewed, not blocked) reaches 6.
- **Admin actions** (trigger on `audit_logs`): email blocked/unblocked, alerts cleared, data reset, activity cleared, two-step reset, wallet corrections, customer deactivate/reactivate/delete, password reset sent, receipt-archive changes, all exports, and any change to staff, role permissions, bank accounts or settings — with who (role), item, details and before/after.
- **Notification copies** (trigger on `notifications_outbox` status → sent/dead for email, push, archive): channel, event, recipient, order/job/top-up, amount, attempts, error.
- Switches (Admin → Notifications → Telegram activity feed; `telegram_feed` private setting, Super Admin): security / admin actions / notification copies (default on). Sent right after the request (`telegramSoon()` in `requirePermission` and `recordSecurityEvent`; copies after each customer-message dispatch). Feed messages older than 24 h are skipped by the sender and purged after 2 days by the daily maintenance, so nothing floods in when Telegram is connected later.

## Clearing security alerts (requested 2026-11-20) — verified

Migration **0035**. `npm run test:smoke:security-review` (9), SQL `99zze_*`.
- `security_reviews` (RLS, no direct access): `admin_mark_security_reviewed(type, subjects, note)` (`security.manage`, Super Admin; audited `security_reviewed`). `admin_suspicious_emails` / `admin_suspicious_customers` now count only activity **after** the last review, so a reviewed email/customer leaves the lists and the red badge and returns only on new activity; events are kept. Security page: "Mark as reviewed" per row, "Mark all N as reviewed" (optional note), "Recently reviewed"; the Overview "Failed admin sign-ins" card colour follows unreviewed attempts ("all reviewed").

## Export everything + reset test data (requested 2026-11-20) — verified

Migration **0034**. `npm run test:smoke:export-reset` (18 checks; WIPES local orders/customers — runs last), SQL `99zzd_*`, unit `data-export.test.ts`.
Owner choices: reset = clear test data before launch; export = one Excel workbook; strict safeguards.

- New permission `data.manage` (Super Admin only). Admin → **Export & reset**.
- **Export everything**: `/admin/data/export` → About + 29 sheets (orders, items, payments, history, notes, printing jobs/files, customer accounts + email, customers, addresses, wallet top-ups/ledger, reviews, back-in-stock requests, products, images, categories, inventory, promotions, personal codes, zones, banks, printing prices, banners, settings, staff, activity log, security events, blocked emails) via `admin_data_export(area, offset, limit)` (allow-listed; token hashes / idempotency keys / push keys never exported; files not included). Recorded (`export_all`).
- **Reset test data** `admin_reset_test_data(phrase)`: refused unless the phrase is exactly `RESET <English business name>` AND the same admin exported everything in the last 30 minutes (DB-checked); the app also requires a fresh authenticator code (failed codes are security events) and a tick box + confirm dialog. Deletes orders (+items/payments/history/notes), printing jobs (+files), customers, customer sign-in accounts (non-staff `auth.users`), wallet top-ups + ledger, reviews, back-in-stock requests, saved baskets, push subscriptions, outbox, rate limits, security events, activity log (except `audit_cleared` / `data_reset`); inventory movements linked to orders (stock levels kept). Order / printing / top-up numbers restart (ET-10001, …). Keeps products, categories, promotions, banners, settings, banks, zones, prices, staff (+2FA), blocked emails. Append-only guards are bypassed only inside the function (transaction-local flags) and the `data_reset` record can never be deleted. Afterwards the server removes the now-unreferenced receipts / printing documents from Storage (`reset_storage_leftovers`, service role).
- Gotcha found by the browser test: hosted Supabase rejects `DELETE` without `WHERE` on API calls (pg_safeupdate, SQLSTATE 21000) → bulk deletes use `where true`; customer activity entries are removed before the accounts (their `actor_id` would otherwise need an update, which the append-only log refuses).

## Safety net, stock alerts, reviews, sales reports (requested 2026-11-20) — verified

Migrations **0031–0033**. Browser suites `test:smoke:stock-alerts` (14), `test:smoke:reviews` (17), `test:smoke:reports` (14); SQL `99zza_*`, `99zzb_*`, `99zzc_*`; unit `sales-report.test.ts`, email template cases.

- **CI** (`.github/workflows/ci.yml`): every push / pull request runs lint, typecheck (`next typegen && tsc`), unit tests, production build (placeholder public env, no secrets) and the SQL suite twice (migrations, then production bundle). **Dependabot** (`.github/dependabot.yml`): weekly npm updates (minor+patch grouped), monthly Actions updates; each opens a pull request checked by CI — merge in GitHub only when CI is green. The repository was renamed to `Fikireyesusba/abiye` (old URL redirects).
- **Stock alerts (0031)**: trigger on `products.stock_quantity/status` → Telegram `low_stock` / `out_of_stock` + English staff email (`staff_low_stock` / `staff_out_of_stock`) to active staff whose role has `inventory.manage`, once per crossing. `stock_alerts` (RLS: own rows; stock managers read all) via `request_stock_alert` / `cancel_stock_alert` (confirmed active non-staff customers, product must be sold out, ≤ 50 open). Restock 0 → >0 sends `customer_back_in_stock` email (+ push if subscribed) once per request. Product page: "Notify me when available" (client component; page stays cacheable). Inventory: "N customers waiting"; red badge = active products at/below their level (`admin_low_stock_count`).
- **Reviews (0032)**: `product_reviews` (public: approved rows, safe columns only — no user/order), `submit_product_review` only with a **completed** order containing the product; edits/updates return to pending; `delete_my_product_review`; `admin_product_reviews` / `admin_moderate_review` (new permission `reviews.manage`: Super Admin + Manager; audited). `products.rating_avg/rating_count` maintained by trigger from approved reviews. Shop: stars on cards and product page, reviews list ("Verified purchase", first name + initial), JSON-LD aggregateRating, review box with status/rejection reason, "Write a review" on completed orders. Ratings/reviews are read separately and tolerate a missing migration (shop keeps working before 0032 is applied). Admin → Reviews (To approve / Published / Rejected), badge.
- **Sales reports (0033)**: `admin_sales_report(from, to)` (`analytics.view`, Super Admin; ≤ 1 year): money counted on the payment **verification** day (Addis); totals (orders placed/paid, sales split products/printing/delivery/discounts, paid by bank vs balance, top-ups, money into the bank, cancelled after payment + refunds), by bank account, by day, verified by staff, top products, cancelled-after-payment list. Admin → **Sales reports**: Daily closing / Monthly statement, Print (admin chrome hidden in print), Excel (6 sheets; `export_sales` audited).

## Printing documents deleted at pickup + payment receipt archive (requested 2026-11-20) — verified

Migration **0030**. `npm run test:smoke:archive-pickup` (20 browser checks, own app on :3104 with a mock Resend), SQL `99zz_*`, unit `receipt-archive.test.ts`.

- **Pickup clean-up**: "Mark collected / delivered (deletes documents)" (confirm) → the job's files are removed from storage immediately and recorded (`printing_files_deleted`, audited); the job record stays. A DB trigger sets `files_delete_after = now()` when a job becomes `completed`, so the daily storage maintenance removes them if the immediate delete fails (`printing_files_due_for_deletion` now inclusive). Migration also marks earlier completed jobs due. Customer job page: "Your files have been deleted from our system"; help/privacy wording updated. Retention days remain the upper limit for jobs never completed.
- **Receipt archive** (owner choice: email, on decision): Admin → Notifications → *Payment receipt archive* (Super Admin, `settings.manage`): archive address (private setting `receipt_archive`, `admin_set_receipt_archive`, audited; the previous address is emailed when it changes), Send test email, status (archived / waiting / failed, last error), **Send past receipts** (date range; dedupe = never twice). Triggers on `payment_submissions` / `wallet_topups` queue an outbox row (channel `archive`, 20 attempts, never dropped for age) when a receipt is verified or rejected; `src/lib/email/archive.ts` downloads the receipt from private storage and emails it as an attachment via Resend with result, order/top-up, amount, bank + account, reference, customer, uploaded/decided time (Addis), decided by, reason, SHA-256. Sent immediately after the decision; retried by the notifications cron. Retry button on Notifications now re-sends any channel.

## Payments export to Excel (requested 2026-11-20) — verified

Migration **0029**. `npm run test:smoke:payments-export` (14 browser checks), SQL `99z_*` (15 assertions), unit `payment-export.test.ts`, related suites green.

- **Payments → Export verified & rejected payments to Excel** (`payments.view`: Super Admin + Manager): period by **decision date** (Addis time, ≤ 1 year), Verified + rejected / Verified only / Rejected only, optional **wallet top-ups** sheet (only with `wallet.manage`). Pending payments are never included.
- Sheets: Summary (counts + amounts per result), Order payments (result, decided at/by, rejection reason, order + status, customer name/phone/email, amount expected vs order total, bank + account, bank reference, receipt file + upload time, warnings: reference/receipt reused on other orders, amount mismatch), Wallet top-ups.
- DB: `admin_payments_export`, `admin_topups_export` (SECURITY DEFINER, permission-checked, ≤ 50,000 rows; fetched in pages of 1,000); `admin_log_export('payments')` records each export (`export_payments`). 20 exports/hour per admin.

## Saved personal details + activity log export/clear (requested 2026-11-20) — verified

Migration **0028**. `npm run test:smoke:profile-activity` (17 browser checks), SQL `99y_*`, full regression green.

- **My account → Personal details**: shown read-only (name, email, phone, delivery city, address; "Not set" when empty) with a **Change personal details** button → edit form (Save / Cancel). New columns `customer_accounts.default_zone_id` / `default_address` (customer may update only these + name/phone). Checkout prefills name, phone, city and address from the account; a delivery order saves the latest city/address back. Changes appear on the customer timeline.
- **Activity log → Export to Excel** (`audit.view`): date range + area → `.xlsx` (Addis time, who, role, what, area, item, changes, details; ≤ 50,000 rows; 20 exports/hour); each export is itself logged (`export_activity`).
- **Activity log → Clear old entries** (new permission `audit.manage`, Super Admin only): removes entries **before** a chosen date; the last 30 days are always kept (DB-enforced), the admin must tick "I downloaded an Excel export", confirm dialog, and each clearing is recorded permanently (`audit_cleared`, never removable). Otherwise the log stays append-only (trigger allows deletes only inside `admin_clear_audit_logs`).

## Security & health monitoring (requested 2026-11-20) — verified

Migration **0027**. `npm run test:smoke:security` (20 browser checks), SQL `99x_*`, full regression (19 suites) green.

- `security_events` (email used, account, hashed network, device; passwords never stored; purged after 180 days by the maintenance job): admin sign-in failed / non-staff tried admin / wrong two-step code / admin signed in / customer sign-in failed / staff tried customer sign-in / blocked sign-in or sign-up / rate limited. Recorded from the sign-in, two-step, sign-up and password-reset actions (`src/lib/security/events.ts`, never throws).
- **Blocked emails** (owner's choice instead of alert messages): Super Admin (`security.manage`) blocks from the Security page; refused at sign-up (app + `auth.users` trigger for direct API sign-ups), sign-in (app; existing account deactivated + Supabase ban), password reset/confirmation emails (silently skipped) and ordering/top-ups (DB `email_blocked`). Staff emails are refused (manage under Staff). Unblock reactivates accounts that were deactivated by the block. Audited.
- **/admin/security** (`audit.view`, Super Admin): Overview (24 h counters, payments/top-ups waiting, out of stock, **site health**: email/phone/Telegram configuration, scheduled-job heartbeats from `cron_runs` (flag after 36 h), unpaid orders not expiring, paid orders waiting > 24 h, notification queues per channel), Suspicious emails (scored; admin attempts weigh more; networks counted; Block), Suspicious customers (repeated unpaid/expired orders, rejected receipts, receipts/references reused by another customer, many failed sign-ins, baskets + unpaid orders), Blocked (Unblock), Admin sign-ins, All events. Red badge = high-risk emails in the last 24 h not yet blocked.

## Wallet / shop credit (requested 2026-11-20) — verified

Migration **0026**. `npm run test:smoke:wallet` (21 browser checks), SQL `99w_*` (30+ assertions), full regression green. Owner decisions: max balance **10,000 ETB**; balance pays an order **only if it covers the whole total**; **no withdrawals** (shop credit; refunds of cancelled balance-paid orders go back to the balance). Regulatory note given to the owner (NBE stored-value rules — confirm with accountant/lawyer).

- DB: `customer_accounts.wallet_balance_etb` (≥ 0, not customer-writable), append-only `wallet_ledger` (balance_after per row), `wallet_topups` (receipt in `payment-receipts/topups/<user>/…`, content-checked, duplicate receipt/reference flagged), permissions `wallet.manage` (Super Admin + Manager: verify/reject) and `wallet.adjust` (Super Admin: corrections with reason). All money moves in `private.wallet_post` (row lock, never < 0). Limit counts pending top-ups; re-checked at verification. `create_order_for_user` with `payment_method='wallet'` pays atomically (insufficient → whole checkout rolled back; retry never charges twice); paid order confirmed instantly, "please pay" messages removed, staff Telegram `wallet_order_paid`. Cancel → `refund_wallet_order` trigger credits back, payment `refunded`. `storage_orphans` keeps top-up receipts.
- Customer: My account balance card; `/account/wallet` (balance, pending, limit, bank details, top-up form, requests with rejection reasons, history); checkout "How do you want to pay?" (balance option disabled when it does not cover the total); emails + phone notifications for verified/rejected top-ups; Help section.
- Admin: `/admin/wallet` (To verify with receipt preview + duplicate warning, Verified, Rejected, Balances with total owed); red badge; customer page "Wallet balance" panel (ledger + Super Admin correction); activity log entries.
- Fixes found by tests: amount over the limit now explains the limit instead of a silently disabled button; wallet admin looked up customer names among only the newest 500 accounts (now per customer on the page).

## Staff accounts are not customer accounts (requested 2026-11-20) — verified

Migration **0025**. `npm run test:smoke:staff-portal` (9), SQL `99_*`, full regression green.

- Customer sign-in refuses staff/admin logins (`staffAccount` message) and signs them out; a dashboard session is not a customer session (`getCustomerUser` → null), so no My account / checkout; the database refuses orders and printing jobs from staff (`staff_account`).
- **Fix found by the test:** with two-step login, Supabase requires `aal2` to change a password, so staff "forgot password" failed. The reset now sends staff to `/admin/mfa?next=/account/reset-password` first, then back to choose the password. Password reset pages accept any signed-in account (`getSignedInUserId`).

## Orders → Excel export (requested 2026-11-20) — verified

Migration **0024** (audit only; the export works without it). `npm run test:smoke:export` (13 checks: real download opened with exceljs and compared with the DB), unit test of the workbook, regression green.

- Admin → Orders → **Export to Excel** (`orders.view_all`: Super Admin, Manager): date range (Addis Ababa days, ≤ 1 year), all / paid (verified) only / one status → `GET /admin/orders/export` → `.xlsx` with **Summary** (period, counts, order value, verified revenue, delivery fees, discounts, by status), **Orders** (one row per order: number, placed, status, payment, customer, phone, delivery, city, address, items, subtotal, fee, discount, promo code, total, verified at, bank reference) and **Items** (one row per line). Real numbers (ETB format) and dates (Addis time), frozen header + filters, Amharic intact.
- Reads through the admin's session (RLS), rate limited (20/h), recorded in the Activity log (`admin_log_export`). `exceljs` added; `uuid` overridden to 11.1.1 (npm audit clean).

## Customer phone notifications — Web Push (requested 2026-11-19) — verified

Migration **0023**. Verified with `npm run test:smoke:push` (10 checks: own app on :3103, HTTPS mock push service; the test owns the device keys and **decrypts** the aes128gcm payload; SW shows it via CDP deliverPushMessage), SQL `97_*`, unit templates, full regression green.

- `push_subscriptions` (own rows via RLS; endpoints restricted to real push services — prevents server-side requests elsewhere; max 10 devices). Every customer event also queues an outbox row `channel='push'` (only if the customer has a device). `push_targets()` for the worker.
- `src/lib/push/` (`web-push`): short bilingual texts per device language, VAPID, TTL 1 day, 404/410 → device removed, 429/5xx retried, stale rows dropped. Sent with `dispatchSoon()` and by the crons.
- UI: `PushToggle` on My account and the order page (signed-in, order in progress); iPhone outside the installed app → install first; blocked/unsupported explained. Service worker shows notifications and opens the order on tap (`sw.js` v2).
- Optional integration settings (Telegram, Resend, VAPID) are trimmed (spaces/quotes) and, if invalid, switched off and reported instead of breaking the site (`optionalEnvProblems()`); the phone panel lists exactly which VAPID variable is missing/invalid.
- Admin → Notifications: status for customer emails + phone notifications; **VAPID key generator in the owner's browser** (WebCrypto; private key never leaves the browser). Config `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (DEPLOYMENT §10).

## Installable app — PWA for Android and iPhone (requested 2026-11-19) — verified

No migration. `npm run test:smoke:pwa` (15 checks: Chrome installability via CDP = no errors, service worker, offline page, iPhone flow), full regression green.

- `src/app/manifest.ts` (name/tagline from settings, refreshed hourly; standalone; theme #14523f; shortcuts Shop / Printing / My orders); icons in `public/icons/` generated by `scripts/generate-app-icons.cjs` (edit the SVG there to change the design; apple-touch-icon for iPhone).
- `public/sw.js`: pages always from the network (offline → `/offline`, bilingual, works without JS); only immutable `/_next/static` + icons cached (capped at 150 entries); nothing private cached. Served with no-cache + its own CSP; excluded from the proxy.
- `src/components/pwa/pwa.tsx`: service worker registration (production only), Android “Install app” (beforeinstallprompt), iPhone “Add to Home Screen” 3-step sheet, dismissible phone banner (hidden 14 days after “Not now”, never when already installed), install section on /help and in the footer.
- **App icon from the business's own images**: `/app-icon/[32|180|192|512|maskable-512]` (`next/og` ImageResponse) draws the uploaded square **App icon** (Admin → Settings → Business; PNG/JPG, stored as `business.app_icon_path`), else the logo centred on white, else redirects to the built-in `public/icons`. Used by the manifest, the iPhone icon, the browser tab (default favicon removed) and the install banner. Cached 1 h.
- Possible next steps: Google Play listing via PWABuilder (needs `/.well-known/assetlinks.json`), push notifications.

## Customer Help guide + email-link fixes (requested 2026-11-19) — verified

`npm run test:smoke:help` (9), account/checkout/printing/emails suites updated, full regression green; axe scan of /help (desktop EN + phone AM): 0 violations.

- **/help** "Help & how to order" (EN/AM, `src/content/help.ts`): what we offer, create account, shopping, checkout, paying by bank transfer + receipt, after payment (every order status with its badge), tracking, printing, offers/promo codes, cancellations/returns, FAQ. Live values from settings (payment window, file limits, retention, business name). Linked in header, footer, checkout ("How do I pay?") and the order page.
- Email links (order / printing job): signed-out visitors are sent to sign in and returned to the page; signed in with a **different** account → clear notice + "Sign in with another account" (`switchCustomerAccount`) instead of "Order not found".

## Customer email notifications (requested 2026-11-19) — verified

Migration **0022**. Verified with `npm run test:smoke:emails` (12 checks, own app on :3102 + mock Resend API), SQL `96_*`, unit tests for the templates, and every other suite re-run (all pass).

- Outbox channel `email` (`recipient_user_id`; address looked up only when sending). DB triggers queue: order placed (amount, bank details, deadline, receipt link), confirmed, payment rejected (reason), ready for pickup, out for delivery, completed, cancelled, expired; printing price ready, printing ready. `claim_outbox(channel)`; `claim_notifications` now takes Telegram rows only.
- `src/lib/email/templates.ts` (bilingual EN+AM, escaped) and `src/lib/email/dispatch.ts` (Resend API, idempotency key per outbox row, 429/5xx retried with backoff, other 4xx dead, rows older than 2 days dropped). Sent right after the request via `dispatchSoon()` (checkout, payment review, order status, printing quote/status) and by the notifications + expire-orders crons.
- Config: `RESEND_API_KEY`, `EMAIL_FROM` (optional; nothing sent without them). DEPLOYMENT §9.
- `db:types` safety check fixed (it rejected valid output).

## Two-step login for admins (requested 2026-11-19) — verified

Migration **0021**. Verified with `npm run test:smoke:mfa` (16 browser checks incl. direct database-API calls with a password-only token), SQL `95_*`, every other suite re-run (all pass; they now sign in through `tests/e2e/_admin.cjs`, which generates TOTP codes and keeps test secrets in the OS temp dir).

- Supabase Auth MFA (TOTP). Admin sign-in: password → `/admin/mfa` → 6-digit code; first time: QR code + manual key set-up. Mandatory for every admin role; customers unaffected.
- Enforced twice: app (`getAdminContext` requires JWT `aal2`, `requireAdmin` sends aal1 sessions to `/admin/mfa`) and database (`private.mfa_verified()` inside `has_permission` / `is_admin` / `current_role_key` / `my_admin_context`). `my_staff_status()` tells the sign-in flow it is a staff account before the second step.
- Code attempts rate limited (6 / 15 min per user, 30 per IP). Half-finished set-ups are removed before a new QR is issued.
- Staff page: "Two-step login" column (On / Not set up) and **Reset** (Super Admin, not self; removes factors via Auth admin API; audited `mfa_reset`). Owner recovery SQL in DEPLOYMENT §8.
- Local: `supabase/config.toml` enables TOTP (restart local Supabase after changing it). `dev-up` removes a stale docker pid after sandbox restarts; `db:types` no longer overwrites the types file when the database is down.

## Red "waiting for action" badges (requested 2026-11-19) — verified

No migration. Red count bubbles in the admin menu (`src/lib/admin/badges.ts`, `src/components/admin/admin-badges.tsx`), per role (RLS applies): **Payments** = receipts waiting for verification; **Orders** = paid orders waiting to be processed (staff: only assigned); **Printing** = jobs waiting for a quote or paid and waiting to print; **Notifications** = Telegram messages that failed permanently. Header shows a red "N payments to verify" link; on phones the menu button shows the total. Counts refresh every minute while the tab is visible, when the admin returns to the tab, and immediately after any admin action that reloads the page.

## Personal promo codes (requested 2026-11-19) — verified

Migration **0020**. Verified with `npm run test:smoke:personal-promo` (12 browser checks), SQL `90_*`, all other suites re-run (0 failures).

- Promotion option **"Only for selected customers"** (`promotions.restricted`, needs a code, never on the homepage — DB check). `promotion_customers` (RLS; added only via `admin_assign_promotion(p_promotion_id, p_emails[])`, removed by `promotions.manage`). `private.apply_promotion` refuses the code for anyone else (`invalid_promo_code`), so checkout and preview enforce it.
- Admin: give codes by email on the promotion (reports unknown/duplicate emails, list of holders with "used" + Remove), or from a customer's page ("Personal promo codes" panel). Giving/removing is audited on the customer (timeline + Activity log).
- Customer: **My account → My offers** (`my_offers()`): their usable personal codes with copy button, minimum, end date (EN/AM); used once-per-customer codes disappear.

## Phase 7 — finalization (verified)

Verified with `npm run test:smoke:phase7` (22 browser checks) plus every earlier suite re-run under the new CSP (storefront 40, checkout 37, admin 50, printing 37, account 51, customers 30, Telegram 31), SQL suites incl. `80_*`, 139 unit tests, an axe-core WCAG 2.1 AA scan of 25 pages × desktop/phone (0 violations), `npm audit --omit=dev` (0 vulnerabilities). Migration **0019**.

- **Promo codes work at checkout** (they were display-only before): customer enters a code, server-side preview (`quote_promotion`, rate limited), and `create_order` computes the discount itself (`private.apply_promotion`): scope all / category (incl. subcategories) / product, minimum order, optional usage limit, once per customer account, start/end, never makes an order free (≥ 1 ETB), printing not discounted. Discount shown on checkout, order page, admin order. Private codes are no longer readable via the public API (only homepage promotions).
- **/admin/promotions** (`promotions.manage`): promotions (create/edit/delete-if-unused, live/scheduled badges, usage counts) and **homepage banners** (image upload → server content check, internal links only, schedule, order, show/hide; old images removed).
- **/admin/analytics** (`analytics.view` or `reports.operational`): 7d / 30d / 90d / 12m or custom range, day/week/month buckets (Addis Ababa days), verified revenue & paid orders, orders placed, sales by category, best sellers, order status & delivery/pickup split, promo usage, inventory (low/out of stock, stock value). Money figures only with `analytics.view` (Super Admin).
- **Content-Security-Policy** with a per-request nonce on every page (`src/proxy.ts` + `src/lib/security/csp.ts`, unit tested; browser test asserts zero violations). Session refresh now only on session pages.
- **Abandoned uploads** (receipt/printing files uploaded but never submitted) are deleted daily by the storage-maintenance cron (`storage_orphans()`, older than 1 day).
- **Security review**: every public table has RLS; no `public` function executable by `anon`; every SECURITY DEFINER function pins `search_path`; anon has SELECT only on catalog/settings tables; every server action is guarded (permission / session / cron secret) and rate limited where public; admin `next` redirect validated; no secrets in git history; secret key only in server code.
- **Accessibility/mobile**: darker success/info/destructive colours (contrast), names for icon-only links, labelled admin form fields (shared `Field`), keyboard-scrollable tables, chart bars exposed to assistive tech, checkout summary markup, catalog heading order.
- Telegram browser suite now always stops its own app server (it could leave a stale server on :3101).
- Owner hand-off: **docs/GO-LIVE.md**.

## Customer account management (requested 2026-11-19) — verified

Verified with `npm run test:smoke:customers` (30 browser checks incl. real reset/invite emails), all other suites unchanged and passing, `supabase/db-tests/70_*` (SQL), 135 unit tests. Migration **0018**.

- **Admin → Customers → (customer)** "Manage account" panel (new permission `customers.manage`, Super Admin only by default): send password reset email; resend invitation (unconfirmed accounts); **deactivate** (reason required) / reactivate; **delete** (only accounts without orders or printing jobs — otherwise deactivate, order history is kept). Customers list: "Invite a customer" form, Deactivated badge. Staff accounts are refused (`cannot_manage_staff`) — they stay under Staff.
- **Deactivation is enforced 3 ways**: Supabase Auth ban (sign-in refused, mapped to a "deactivated" message); the app ignores an open session of a deactivated account (`getCustomerUser` checks `customer_accounts.deactivated_at`) and refuses sign-in; the database refuses orders/printing jobs (`account_deactivated`, also when only banned) and hides the customer's own data (RLS gated by `private.is_active_customer()`).
- **Per-customer activity timeline**: admin actions with who/why, the customer's own name/phone changes (audit trigger), Supabase Auth events (sign-up, sign-in/out, password reset/change; token refreshes hidden), orders, order status changes, payments submitted/verified/rejected, printing jobs. Plus a "Purchase history" table.
- **Activity log** `/admin/activity` (`audit.view`, Super Admin): every audited change system-wide (customer accounts, payments decisions, order status/assignments, staff/roles, bank accounts, settings, delivery zones, printing prices, products, promotions) with actor name/role, item link, field-by-field changes; filter by area, search, paging. Append-only.
- **Stalled checkouts** `/admin/follow-up` (`customers.view`; dashboard card "Stalled checkouts (2h+)"): unpaid orders (awaiting payment / payment rejected), priced-but-unpaid printing jobs, and **baskets of signed-in customers left without ordering** — 2h / 6h / 1 day / 3 days, with phone / WhatsApp / email. Baskets are saved per account (`customer_carts`, ids + quantities only, RLS own row) by a debounced `CartSync` in the shop layout; placing an order empties it. Guests' baskets are not tracked (not signed in).

## Browser-only deployment (owner preference, 2026-11-19)

The owner does not run anything from a personal computer. Production database setup is `supabase/production-setup.sql` (generated by `npm run db:bundle`: all migrations + category starter + migration bookkeeping, one transaction, refuses to re-run) pasted into the Supabase SQL Editor. Verified on a brand-new Supabase instance: applies cleanly, re-run refused, then all 199 SQL assertions pass. First Super Admin via dashboard + one SQL call (DEPLOYMENT §3). Future migrations: give the owner the new file(s) to paste in order.

**Migrations applied in production by the owner:** 0001–0016 (via production-setup.sql), 0017 (SQL Editor, 2026-11-19). 0018 and 0019 (SQL Editor, 2026-11-19; owner confirmed Analytics works). 0020 (owner verified 2026-11-19). 0021–0027 (SQL Editor, 2026-11-20; owner confirmed). 0028 and 0029 (SQL Editor, 2026-11-20; owner confirmed). 0030–0034 (SQL Editor, 2026-11-20; owner verified with a check query — 0031/0032 had already been applied once). 0035 and 0036 (SQL Editor, 2026-11-20; owner verified with a check query). 0037 and 0038 (SQL Editor, 2026-11-20; owner confirmed). 0039–0046 (SQL Editor, 2026-11-21; owner verified all with a check query). 0047–0049 (SQL Editor, 2026-11-21; owner verified with a check query — 0047 had already been applied once). 0050 and 0051 (SQL Editor, 2026-11-22; owner verified with a check query). 0052 and 0053 (SQL Editor, 2026-11-22; owner verified with a check query). 0054 (SQL Editor, 2026-11-22; owner verified with a check query). 0056 (SQL Editor, 2026-11-23; owner verified with a check query). 0055 (owner verified 2026-11-23). 0057 (SQL Editor, 2026-11-23; owner verified with a check query). 0058 (SQL Editor, 2026-11-23; owner verified with a check query). 0059 (SQL Editor, 2026-11-23; owner verified with a check query). 0060 (SQL Editor, 2026-11-23; owner verified with a check query). Website live on Vercel (`fantaf.xyz`); Super Admin `fantaf.transport@gmail.com` signs in.

Owner progress so far: both Telegram groups connected (orders & payments bot + security bot, test messages received 2026-11-20); Resend domain `fantaf.xyz` + Supabase SMTP + URL configuration (`https://fantaf.xyz`) + 3 bilingual email templates done.

## Decisions made (change if you disagree)

1. ~~Customers are guests~~ → **changed 2026-11-19 at the owner's request: customers must sign up (email + password, email confirmed) to order.** Admin access still requires a Super Admin-created staff profile.
2. Stock is **reserved at order creation** and released on cancel/expiry (default payment window 24 h, editable in settings).
3. Managers may verify payments (see permission matrix note in ARCHITECTURE.md §3).
4. Order tracking = private link token, or order number + 10-char tracking code (rate-limited).
5. Uploads over Vercel's 4.5 MB body limit use Supabase signed upload URLs + server-side verification.
6. Printing price = pages × copies × per-page rule (color/size/sides) + flat service charge.
7. Carts are client-side; the server recomputes everything.

## Needed from the business owner before production

- [x] Business name: **Abiye** (Amharic: አብዬ, confirmed)
- [ ] Logo, brand colors (if different from emerald/gold)
- [ ] Real bank account(s): bank, holder, number, branch, instructions (EN + AM)
- [ ] Delivery cities/zones and fees; free-delivery threshold (if any); payment window
- [ ] Printing prices per color/size/sides; service charge; file retention days
- [ ] Contact phone, email, address, opening hours, social links
- [ ] Domain name; Supabase project; Vercel account; Telegram bot + admin chat
- [ ] Native-speaker review of Amharic translations (`messages/am.json`, seed names)
- [ ] Privacy policy & terms content (or approval of drafts in Phase 7)

## Known limitations / follow-ups

- shadcn CLI registry is blocked in the Claude cloud sandbox; components are authored manually in shadcn format. On a normal machine `npx shadcn@latest add <component>` works.
- `npm install` hit an npm arborist bug resolving vitest peers; `vitest`/`vite` were added with `--legacy-peer-deps`. `npm ci` from the lockfile works normally.
- `src/lib/supabase/database.types.ts` is generated from the local stack (`npm run db:types`); regenerate after every migration.
- Vercel Hobby allows only daily cron jobs, so `vercel.json` runs expiry daily (03:17 UTC); on Vercel Pro change it to hourly. Checkout also expires overdue orders on every new order.
- Product images / site assets uploaded but never attached by admins are not swept (admin-only, low volume).
- Word (.docx) page counts are not automatic (layout-dependent); staff quote them. Customers are not messaged when a quote is ready — they revisit the job link (saved on the job page), or staff call them.
- Deactivating a customer does not cancel their open unpaid orders (they expire at the payment deadline, or staff cancel them). A deactivated customer can still open an order via its private link/tracking code.
- Customer notifications are email only (no SMS).

## Next session

1. Read `AGENTS.md` (Next.js 16 rules), this file, and `docs/ARCHITECTURE.md`.
2. Run `npm run dev:up` — starts Docker if the sandbox restarted, then local Supabase, then checks the API (data persists in Docker volumes). If the DB was reset: `npm run dev:sample-images` and `ADMIN_PASSWORD=LocalDevOwner2026 npm run admin:create -- --email owner@abiye.local --name "Abiye Owner"`.
3. All 7 phases are complete. Ask the owner which migrations production has (update the line above), then work on their requests. Ideas: customer notifications (SMS/Telegram/email when an order is confirmed or a printing quote is ready), Vercel Pro hourly crons, convert the smoke scripts into a Playwright test project.
4. Tests: `npm run check`, `npm run test:db`, then with the app on :3100 (`npx next start -p 3100` after `npm run build`) and `NODE_PATH=$(npm root -g)`: `npm run test:smoke`, `test:smoke:checkout`, `test:smoke:admin`, `test:smoke:printing`, `test:smoke:account`, `test:smoke:customers`, `test:smoke:phase7`, `test:smoke:personal-promo`, `test:smoke:mfa`, `test:smoke:emails` (own app on :3102), `test:smoke:help`, `test:smoke:pwa`, `test:smoke:push` (own app on :3103), `test:smoke:export`, `test:smoke:staff-portal`, `test:smoke:wallet`, `test:smoke:security`; and `npm run test:smoke:telegram` (starts its own app on :3101). Clear `rate_limits` between runs (`delete from rate_limits`) — repeated admin logins hit the login rate limit. Update this file.
