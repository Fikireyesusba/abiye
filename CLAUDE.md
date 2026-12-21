@AGENTS.md

# Project instructions

- Start every session by reading `PROGRESS.md` (status, decisions, next steps) and `docs/ARCHITECTURE.md`.
- Security rules are non-negotiable: never trust browser prices/totals; all money/stock/status changes go through the SQL functions in `supabase/migrations/*_business_functions.sql`; the secret key client (`src/lib/supabase/admin.ts`) is used only after validation + rate limiting; every admin page/action calls `requirePermission()`.
- New tables: enable RLS, revoke from anon/authenticated, add explicit grants + policies, and add tests in `supabase/db-tests/`.
- The owner works ONLY in the GitHub, Vercel, Resend and Supabase web dashboards (no local terminal). After adding a migration run `npm run db:bundle` (a test enforces it) and tell the owner which new migration file(s) to paste into the Supabase SQL Editor, in order.
- New DB error codes: add to `src/lib/errors.ts` and both `messages/*.json` (enforced by tests).
- Admin help (top-right “Help” in the admin portal) must stay in step with the admin portal: when you add, change or remove an admin page, option or rule, update `src/content/admin-help/articles/<slug>.md` (+ `manifest.json` for new sections, screenshots or sources), retake its screenshots with `npm run help:screens -- <slug>` (local server only), then run `npm run help:sync`. `tests/unit/admin-help.test.ts` fails while an article is older than its code.
- Before finishing: `npm run check` (lint, typecheck, unit tests, build) and `npm run test:db`; then update `PROGRESS.md`.
