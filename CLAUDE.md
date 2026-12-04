# AlphaLand portal: guide for Claude

Admin portal (and member page/app) for AlphaLand Unisex Gym, Pondicherry. Owner: Bala.
Live at https://admin.alphaland.co.in. Everything runs on free tiers: Cloudflare Pages
(website) + Supabase (Postgres, Auth, Edge Functions, pg_cron). Read `README.md` first,
then `docs/SETUP.md` (go-live steps) and `docs/RUNBOOK.md` (deploys, backups).

## Layout
- `web/`: React 19 + TypeScript + Vite + Tailwind 4 PWA, TanStack Query, react-router 7, supabase-js.
  Pages in `web/src/pages/`, shared UI in `web/src/components/ui.tsx`, helpers in `web/src/lib/`.
  Talks to Supabase directly; there is no app server.
- `supabase/migrations/`: the whole database. Tables, Row Level Security, and all money
  logic as Postgres functions (`public.*` callable via RPC, helpers in schema `app`).
- `supabase/functions/`: Deno Edge Functions (`health` sends queued email/push and keeps the
  project awake; `invite-staff`; Razorpay and WhatsApp functions are built but switched off).
- `supabase/tests/`: SQL tests run by `scripts/db-test.sh`. `supabase/seed.sql` is sample data
  for local/staging only; `supabase/starter-plans.sql` is placeholder plans for production.
- `mobile/` (once merged): Expo SDK 58 member Android app on the same backend; see `mobile/README.md`
  and `mobile/AGENTS.md`.
- `.github/workflows/`: CI, database deploy (manual), nightly backup, Android build.

## Commands
```bash
# Database: build a throwaway DB from migrations + seed and run all SQL tests (needs Postgres 16)
PGURL=postgres://postgres:postgres@localhost:5432/postgres scripts/db-test.sh

# Web app
cd web && npm ci
cp .env.example .env.local      # staging URL + publishable key; never production
npm run dev                     # http://localhost:5173
npm run typecheck && npm test && npm run build

# Edge Functions
deno check supabase/functions/*/index.ts && deno test --allow-env supabase/functions/
```
Run the checks for whatever you changed before saying a task is done. CI runs all of them on every PR.

## Rules that matter
- **Money is integer paise** (`bigint`), never floats. Display with `money()` from `web/src/lib/format.ts`.
- **Dates are IST.** Use `app.today()` in SQL and `today()`/`date()` in the web app.
- **Never edit an applied migration.** Add a new file `supabase/migrations/<yyyymmddhhmmss>_<name>.sql`.
- **Every new table**: `enable row level security` plus explicit policies (see `*_security.sql`).
  RLS denies by default; a member must only ever see their own rows.
- **Every new `public` function** is callable by any signed-in user, so start it with
  `perform app.require('<permission>');` (or check `app.my_member_id()` for member actions),
  and make it `security definer set search_path = ''`. Money tables are written only through
  these functions, never by direct inserts from the app.
- **Prices, discounts, partner shares, GST and reminders are settings/data, not code.**
  Don't hard-code them.
- **Add a SQL test** in `supabase/tests/` for any new rule, money path or permission.
- Keep UI text plain English for front-desk staff; keep pages usable at 390 px wide.
- Paid features (Razorpay, WhatsApp Cloud API) stay switched off unless Bala decides otherwise.

## Guardrails
- **No secrets in the repo, in code or in chat.** The publishable (anon) key is the only key that
  may appear in the web app. Service-role keys, DB passwords and API keys live in Supabase
  Edge Function secrets or GitHub environment secrets.
- **Never connect to or change the production database from a development machine.** Use the
  staging project or a local Postgres. Production changes go only through the
  "Deploy database changes" workflow, run for `staging` first, then `production`, after merge.
- Work on a branch and open a pull request; never push to `main` directly.
- Never run `supabase/seed.sql` against production.
