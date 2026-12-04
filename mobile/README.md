# AlphaLand member app (Android)

The member app from phase 3 of the plan. It uses the same Supabase project, logins and rules as the
web portal: a member signs in with a code sent to their email and only ever sees their own records.

What members can do:
- see their plan, end date and any balance, and show a QR card at the desk to check in (the card is kept on the phone, so it works offline)
- check themselves in by scanning the gym's QR, if self check-in is on in Settings
- book and cancel classes
- see invoices, visits and messages
- send feedback
- pay or renew online, only once Razorpay is switched on in Settings
- get reminders as phone notifications, once Firebase is set up (step 13 of `docs/SETUP.md`)

## How it is built

Expo SDK 58 (React Native), Expo Router, TanStack Query and supabase-js. Screens are in `src/app/`;
shared code is in `src/lib/` and `src/components/`. The `android/` folder is generated at build time
(`npx expo prebuild`) and is not committed.

## Getting an install file

GitHub builds it for free: **Actions → Android app → Run workflow**, then download the
`alphaland-member-N` artifact and open the `.apk` on an Android phone (allow "install unknown apps").
Pull requests that change `mobile/` build one automatically against staging.

The build reads these from the GitHub environment (`staging` or `production`):

| Name | Kind | What |
|---|---|---|
| `SUPABASE_PROJECT_REF` | variable | already set up for database deploys |
| `SUPABASE_ANON_KEY` | variable | the project's publishable key (safe to ship in the app) |
| `GOOGLE_SERVICES_JSON` | secret, optional | Firebase config file contents; turns on phone reminders |
| `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | secrets, optional | the gym's upload key; needed only for Google Play. Also produces an `.aab` |

## Working on it

```bash
cd mobile
cp .env.example .env      # point at staging
npm install
npm run typecheck && npm test
npx expo start            # needs a development build for camera and notifications
```

Expo changes between SDK versions; read `AGENTS.md` before changing native modules.
