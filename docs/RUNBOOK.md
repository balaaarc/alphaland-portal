# Runbook

## Deploying a change
1. Changes arrive as pull requests. CI runs the database tests and builds the app.
2. Cloudflare posts a preview link on the pull request (it uses the staging database).
3. If the pull request adds files under `supabase/migrations` or `supabase/functions`,
   run **Actions → Deploy database changes** for `staging`, check the preview,
   merge, then run it for `production`.
4. Merging to `main` deploys the website to production automatically.

Rules for new migrations: never edit an applied migration; add a new file.
Every new table needs `enable row level security` and explicit policies.
New functions in `public` are callable by signed-in users, so start each with
`perform app.require('<permission>');`.

## Restoring a backup
1. Download the newest `alphaland-YYYY-MM-DD.tar.gz.gpg` from Google Drive.
2. Decrypt: `gpg --decrypt alphaland-....tar.gz.gpg | tar xz` (asks for the passphrase).
3. Restore into the **staging** project first (Project Settings → Database → connection string):
   ```
   psql "$STAGING_DB_URL" -f dump/roles.sql
   psql "$STAGING_DB_URL" -f dump/schema.sql
   psql "$STAGING_DB_URL" -c "set session_replication_role = replica" -f dump/data.sql
   ```
4. Check the portal against staging. Restore to production the same way only if production is lost.
5. Record the date of each quarterly restore test here.

| Date | Backup restored | Took | Checked by |
|------|-----------------|------|------------|

## Rotating keys (every 6 months, or when someone with access leaves)
- Supabase: Project Settings → API Keys → roll the secret key; Edge Functions pick it up automatically.
- Brevo: create a new API key, update `BREVO_API_KEY`, delete the old one.
- GitHub secrets: update `SUPABASE_DB_URL` after changing the database password.

## If the database was paused
Supabase emails a warning first. Open the project dashboard and click **Restore**.
The UptimeRobot health check normally prevents this.
