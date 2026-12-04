# AlphaLand portal

Admin portal for AlphaLand Unisex Gym, Pondicherry: members, plans and
discounts, renewals, payments and invoices, QR check-in, expenses, partner
settlements, staff and payroll, and reminders. Phase 2 adds enquiries and
follow-ups, free trials, class booking, a shop with stock, an equipment log,
member feedback, refunds, member import, offline check-in, a member self-service
page, and optional Razorpay payment links and a WhatsApp inbox. Phase 3 adds a
member Android app ([mobile/](mobile/README.md)).

Built to run for ₹0 a month: a static React app on **Cloudflare Pages** and
**Supabase** (Postgres, logins, Edge Functions, scheduled jobs).

- **Live address:** <https://admin.alphaland.co.in> (members sign in at the same address)
- **Setup for going live:** [docs/SETUP.md](docs/SETUP.md)
- **Deploying, restoring, rotating keys:** [docs/RUNBOOK.md](docs/RUNBOOK.md)

## How it is built

| Part | Where | Notes |
|---|---|---|
| Member app | `mobile/` | Expo (React Native) Android app for members, same Supabase backend. Built into an APK by GitHub Actions. |
| Web app | `web/` | React 19 + TypeScript + Vite + Tailwind, installable PWA. Talks to Supabase directly with supabase-js. |
| Database | `supabase/migrations/` | Tables, Row Level Security on every table, money logic as Postgres functions. Money is stored in paise. |
| Server functions | `supabase/functions/` | `invite-staff` (needs the secret key), `health` (uptime ping, keeps the project awake, sends queued email and push), `payment-link` and `razorpay-webhook` (online payments), `whatsapp-webhook` and `whatsapp-send` (inbox). `health` also sends app notifications through Firebase. Webhooks check the provider's signature. |
| Schedules | pg_cron (in the migrations) | 09:00 IST reminders, recurring expense drafts on the 1st. |
| Backups | `.github/workflows/backup.yml` | Nightly encrypted dump to Google Drive. |

Security model: every table denies by default; policies check the user's role
permissions (`app.has_perm`). Owner, partner and manager logins need two-step
verification before finance, payroll and settings data are visible. Invoices,
payments, subscriptions, settlements and payslips can only be written through
checked functions, and every change lands in an append-only audit log.

## Working on it locally

Needs Node 22 and Postgres 16 (`psql`).

```bash
# database: build a throwaway database from the migrations and run the SQL tests
PGURL=postgres://postgres:postgres@localhost:5432/postgres scripts/db-test.sh

# web app
cd web
cp .env.example .env.local   # point at your staging project
npm install
npm run dev
npm test && npm run typecheck
```

The SQL tests (`supabase/tests/`) check pricing, discounts, GST, renewals,
freezes and check-in rules, reproduce the SRS settlement and payroll worked
examples, and log in as each role to prove what they can and cannot see.
