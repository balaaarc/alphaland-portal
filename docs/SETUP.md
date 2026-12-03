# Going live: setup steps for Bala

Everything here is free. Each step says what to click and what to copy where.
Keep every password and key in a password manager; never paste them into chat
or commit them to the repository.

Estimated time: about 1 hour the first time.

## 1. Supabase (database, logins, server functions)

1. Go to <https://supabase.com>, sign in with your GitHub account.
2. Create **two** projects in your own organisation, both in region
   **South Asia (Mumbai)**:
   - `alphaland-prod` for real data
   - `alphaland-staging` for trying things out with sample data
   Save each project's **database password**.
3. In each project, open **Project Settings → API Keys** and note:
   - the **Project URL** (`https://xxxx.supabase.co`) and the **project ref** (the `xxxx` part)
   - the **publishable** key (or the legacy **anon** key). This one is safe in the browser.
   - Never copy the **secret / service_role** key anywhere except Supabase itself.
4. In each project, **Authentication → Sign In / Providers**:
   - turn **off** "Allow new users to sign up" (staff are invited by the owner)
   - keep Email enabled; set minimum password length to 10
5. **Authentication → URL Configuration**: set Site URL to your Cloudflare
   address from step 3 (for example `https://alphaland.pages.dev`) and add it to
   Redirect URLs.
6. **Authentication → Multi-Factor**: make sure **TOTP (authenticator app)** is enabled.

## 2. Put the database in place

The easiest way is the GitHub workflow that is already in the repository.

1. Create a Supabase access token: avatar → **Account preferences → Access Tokens**.
2. In GitHub, open the repository → **Settings → Environments**, create two
   environments, `staging` and `production`. In each, add:
   - secret `SUPABASE_ACCESS_TOKEN` (same token in both)
   - secret `SUPABASE_DB_PASSWORD` (that project's database password)
   - variable `SUPABASE_PROJECT_REF` (that project's ref)
3. **Actions → Deploy database changes → Run workflow**, choose `staging`.
   Run it again with `production`.
4. Staging only: open the staging project's **SQL Editor**, paste the contents
   of `supabase/seed.sql` and run it. This loads sample members, plans,
   partners and staff so you can try everything. Do **not** run it on production.

## 3. Your owner login

In each project:

1. **Authentication → Users → Add user → Create new user**: your email and a
   strong password, tick "Auto confirm".
2. **SQL Editor**, run (with your email):
   ```sql
   select app.bootstrap_owner('you@example.com', 'Bala');
   ```
3. When you first sign in to the portal it shows a QR code. Scan it with
   Google Authenticator or Microsoft Authenticator and type the 6-digit code.
   Partners and managers do the same on their first sign-in.

## 4. Cloudflare Pages (the website)

1. Sign in at <https://dash.cloudflare.com> (free plan).
2. **Workers & Pages → Create → Pages → Connect to Git**, pick
   `balaaarc/alphaland-portal`.
3. Build settings:
   - Framework preset: **None**
   - Root directory: `web`
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Environment variable `NODE_VERSION` = `22`
4. Environment variables:
   - **Production**: `VITE_SUPABASE_URL` = prod Project URL, `VITE_SUPABASE_ANON_KEY` = prod publishable key
   - **Preview**: the same two, but from the **staging** project
5. Save and deploy. The site appears at `https://<name>.pages.dev`. Every
   merge to `main` updates production; every pull request gets its own preview
   link pointing at staging.
6. Optional, later: add your own domain under **Custom domains**.

## 5. Email (Brevo, free 300 a day)

1. Sign up at <https://www.brevo.com>, verify the sender email you want
   members to see (for example the gym's Gmail, or `noreply@yourdomain` once
   you have a domain).
2. **SMTP & API → API Keys → Generate**.
3. In each Supabase project, **Edge Functions → Secrets**, add:
   - `BREVO_API_KEY` = the key
   - `MAIL_FROM` = the verified sender address
   - `HEALTH_KEY` = any long random word (used in step 7)
   - `PORTAL_ORIGIN` = your portal address, e.g. `https://alphaland.pages.dev`
4. So that staff invites and password resets don't hit Supabase's tiny
   built-in email limit, in **Authentication → Emails → SMTP Settings** turn on
   custom SMTP with Brevo's SMTP host `smtp-relay.brevo.com`, port 587, and the
   SMTP login and key from Brevo's **SMTP** tab.

## 6. Nightly encrypted backup to Google Drive

1. Choose a long backup passphrase and store it safely. Without it the
   backups cannot be opened, by anyone, including you.
2. On your computer, install rclone (<https://rclone.org/install/>), run
   `rclone config`, create a remote named **gdrive** of type Google Drive,
   and sign in with your Google account. Then run `rclone config file` to find
   the config file and copy its whole contents.
3. In GitHub → **Settings → Secrets and variables → Actions**, add repository secrets:
   - `SUPABASE_DB_URL`: production project → **Connect** → Session pooler
     connection string, with your database password filled in
   - `BACKUP_PASSPHRASE`: the passphrase
   - `RCLONE_CONFIG`: the rclone config contents
4. **Actions → Nightly backup → Run workflow** once to test. Backups appear in
   Google Drive under `AlphaLand backups/daily` (last 30 days) and
   `AlphaLand backups/monthly` (last 12 months). GitHub emails you if a run fails.

To restore, see "Restoring a backup" in `docs/RUNBOOK.md`.

## 7. Health check that keeps the free database awake

1. Sign up at <https://uptimerobot.com> (free).
2. Add an **HTTP(s)** monitor, every 5 minutes, URL:
   `https://<prod-ref>.supabase.co/functions/v1/health?key=<HEALTH_KEY>`
3. Add your email as the alert contact.

The same call also sends queued email reminders, so reminders go out within
about 5 minutes (never during the quiet hours set in Settings → Rules).

## 8. Before the front desk starts

In the portal (production), signed in as owner:

1. **Settings → Business**: phone, UPI ID, WhatsApp number, GSTIN if registered.
2. **Settings → Rules → Tax**: turn on GST only if the gym is GST-registered.
3. **Plans & prices**: enter the real plans and prices.
4. **Discounts**: enter the discounts you give today.
5. **Partners**: add partners and set the real shares.
6. **Staff → Add staff**: invite each staff member; set salaries.
7. **Members**: add members (bulk import from Excel comes next).
