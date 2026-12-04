# Contributing

Thanks for helping with the AlphaLand portal. This repository is private.

## 1. Get access
Ask Bala to invite your GitHub account as a collaborator (Write access). Accept the invite
from the email or from <https://github.com/balaaarc/alphaland-portal/invitations>.
For local development Bala will also share the **staging** Supabase URL and publishable key.
Nobody needs production keys to develop.

## 2. Run it locally
Needs Node 22, Postgres 16 (`psql`) and, for server functions, Deno 2.
```bash
git clone https://github.com/balaaarc/alphaland-portal.git
cd alphaland-portal
PGURL=postgres://postgres:postgres@localhost:5432/postgres scripts/db-test.sh   # database tests
cd web && npm ci && cp .env.example .env.local   # put the staging values in .env.local
npm run dev                                       # http://localhost:5173
```

## 3. Work with Claude
`CLAUDE.md` tells Claude how the project is built and what it must not do, so it is read
automatically.
- **Claude Code on your computer:** install it (<https://claude.com/claude-code>), then run
  `claude` inside the cloned folder.
- **Claude Code on the web:** open <https://claude.ai/code>, connect your GitHub account when
  asked, install the Claude GitHub App on `balaaarc/alphaland-portal` if prompted (only Bala can
  approve that for this repository), and pick the repository.

Describe the change you want; ask Claude to run the tests and open a pull request.

## 4. Pull requests
1. Create a branch from `main` (`feature/short-name`), commit, push, open a PR to `main`.
2. CI must pass: database tests, web type check/tests/build, function checks (and the Android
   build when `mobile/` changes).
3. Cloudflare posts a preview link that uses the staging database.
4. Bala reviews and merges. If the PR changes `supabase/migrations` or `supabase/functions`,
   run **Actions → Deploy database changes** for `staging`, check the preview, merge, then run it
   for `production`. Merging to `main` publishes the website.

## Rules
See "Rules that matter" and "Guardrails" in `CLAUDE.md`: money in paise, IST dates, new
migrations instead of edits, RLS on every table, permission checks in every function, tests for
new rules, and no secrets or production access from development machines.
