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
   - turn **off** "Allow new users to sign up" for now (staff are invited by
     the owner; step 9 turns it on when members start signing in)
   - keep Email enabled; set minimum password length to 10
5. **Authentication → URL Configuration**: nothing to do for production. The
   deploy workflow (step 2) sets the Site URL to `https://admin.alphaland.co.in`
   and adds it to Redirect URLs. For staging, add the staging `pages.dev`
   address here yourself (or set it as the `PORTAL_ORIGIN` variable of the
   `staging` GitHub environment and re-run the deploy).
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
5. Production only, optional: to start with the sample plans and discounts (and no
   test members), paste and run `supabase/starter-plans.sql` in the production
   **SQL Editor**. Change the prices in the portal before the desk sells anything.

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
   - Optional, for phone notifications to members: `VITE_VAPID_PUBLIC_KEY`
     (see step 11)
5. Save and deploy. The site appears at `https://<name>.pages.dev`. Every
   merge to `main` updates production; every pull request gets its own preview
   link pointing at staging.
6. Your own address, `admin.alphaland.co.in` (the domain is registered at GoDaddy):
   - In the Pages project, **Custom domains → Set up a custom domain**, type
     `admin.alphaland.co.in`. Cloudflare shows a CNAME target, normally
     `<project>.pages.dev`.
   - In GoDaddy, **My Products → alphaland.co.in → DNS → Add New Record**:
     type **CNAME**, name **admin**, value = that `pages.dev` target, TTL 1 hour.
   - Back in Cloudflare, wait until the domain shows **Active** (minutes to a few
     hours). Cloudflare adds the HTTPS certificate by itself.
   - The `pages.dev` address keeps working too, but staff should use
     `https://admin.alphaland.co.in`.

## 5. Email (Brevo, free 300 a day)

1. Sign up at <https://www.brevo.com> and add the sender
   `noreply@alphaland.co.in` (or the gym's Gmail). For the domain sender, Brevo
   (**Senders, Domains → Domains → Add a domain**) lists a few DNS records;
   add each one in GoDaddy's DNS page for `alphaland.co.in` exactly as shown.
   Mail from your own domain is much less likely to land in spam.
2. **SMTP & API → API Keys → Generate**.
3. In each Supabase project, **Edge Functions → Secrets**, add:
   - `BREVO_API_KEY` = the key
   - `MAIL_FROM` = the verified sender address
   - `HEALTH_KEY` = any long random word (used in step 7)
   - (`PORTAL_ORIGIN` is set by the deploy workflow: `https://admin.alphaland.co.in`
     for production.)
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
7. **Members → Import**: save your Excel sheet as CSV and import it. Run the
   check first; it saves nothing and lists any bad rows. Then import for real.
   Each member's balance due becomes an "Opening balance" invoice.
8. **Settings → Rules → Check-in**: print the gym QR code for members who
   check themselves in (only if you turn self check-in on), and set the gym's
   location so it only works inside the gym.
9. Give members their sign-in: they open the portal, tap **I'm a member** and
   enter the email you saved on their record. They get a code or a link.

## 9. Member sign-in emails

Members sign in with a one-time code sent to their email.

1. In Supabase, **Authentication → Sign In / Providers**: turn **on** "Allow
   new users to sign up". This is safe: a new login only sees its own member
   record, and only when its email matches a member with no login yet. Staff
   are still added only by the owner.
2. **Authentication → Email Templates → Magic Link**: add the line
   `Your code: {{ .Token }}` so members can type the code instead of
   tapping the link (the link works too).

## 10. Online payments with Razorpay (optional, off by default)

Only do this once you decide to take online payments. Razorpay charges about
2% per payment; the portal records the fee as an expense automatically.

1. Sign up at <https://razorpay.com> and finish the business checks.
2. **Account & Settings → API Keys**: generate a key. In each Supabase project,
   **Edge Functions → Secrets**, add `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`.
   Use test keys on staging.
3. **Account & Settings → Webhooks → Add**:
   - URL: `https://<ref>.supabase.co/functions/v1/razorpay-webhook`
   - Secret: any long random text; add the same text in Supabase as
     `RAZORPAY_WEBHOOK_SECRET`
   - Events: `payment_link.paid`, `payment_link.expired`, `payment_link.cancelled`
4. In the portal, **Settings → Rules → Online payments (Razorpay)**: turn it on. Staff then
   see **Payment link** on a member's dues, and members can pay or renew from
   their own page if you allow it.

## 11. Phone notifications (optional)

1. On any computer with Node: `npx web-push generate-vapid-keys`.
2. Supabase **Edge Functions → Secrets**: `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`.
3. Cloudflare Pages environment variable `VITE_VAPID_PUBLIC_KEY` = the public key,
   then redeploy. Members can then tap **Turn on** under "Reminders on this phone" on their page.

## 12. WhatsApp inbox (optional, off by default, has running costs)

The free option (the desk taps a WhatsApp link) works without any of this.
The inbox lets the desk read and answer members' WhatsApp messages inside the
portal. Meta charges for messages the gym starts; replies within 24 hours of
the member's last message are free.

1. In Meta's **WhatsApp Business Platform**, create an app, add a phone number
   that is **not** already used in the WhatsApp phone app, and create a
   permanent **system user token**.
2. Supabase **Edge Functions → Secrets**:
   - `WHATSAPP_TOKEN` = the system user token
   - `WHATSAPP_APP_SECRET` = the app secret (App settings → Basic)
   - `WHATSAPP_VERIFY_TOKEN` = any long random text
3. In the Meta app, **WhatsApp → Configuration → Webhook**:
   - Callback URL: `https://<ref>.supabase.co/functions/v1/whatsapp-webhook`
   - Verify token: the same `WHATSAPP_VERIFY_TOKEN`
   - Subscribe to the `messages` field
4. Portal **Settings → Rules → WhatsApp inbox**: turn it on and enter the phone
   number ID. **Inbox** then appears in the menu.

## 13. Member Android app (phase 3)

The app is built for free on GitHub; you only pay when publishing to Google Play.

1. In GitHub, **Settings → Environments → staging**, add a variable `SUPABASE_ANON_KEY`
   with the staging publishable key. Do the same in **production** with the prod key.
2. **Actions → Android app → Run workflow**, choose staging. After about 15 minutes,
   download the `alphaland-member-…` file at the bottom of the run, unzip it and open
   the `.apk` on an Android phone to install a test copy.
3. Phone reminders (optional, free): create a project at
   <https://console.firebase.google.com>, add an **Android app** with package name
   `in.alphalandgym.member`, and download `google-services.json`.
   - In GitHub, add its whole contents as the environment secret `GOOGLE_SERVICES_JSON`.
   - In Firebase, **Project settings → Service accounts → Generate new private key**.
     In each Supabase project, **Edge Functions → Secrets**, add the whole file as
     `FIREBASE_SERVICE_ACCOUNT`.
   - Rebuild the app. Members then get a "Reminders on this phone" switch under **More**.
4. Publishing (when you're ready): buy a Google Play developer account (US$25 once).
   - Make an upload key once on any computer with Java:
     `keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000`.
     Keep the file and passwords in your password manager.
   - Add the production environment secrets `ANDROID_KEYSTORE_BASE64` (the output of
     `base64 -w0 upload.jks`), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`upload`)
     and `ANDROID_KEY_PASSWORD`.
   - Run the workflow for production and upload the `.aab` file in the Play Console.

