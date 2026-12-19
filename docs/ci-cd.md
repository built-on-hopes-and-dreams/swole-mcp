# CI/CD

One stage only: **preview**. Push to `main` = deploy what changed.
Every deploy step is a script (`scripts/deploy/*.mjs`) that runs the same in CI and on a laptop.

| Workflow | When | Does |
|---|---|---|
| `ci.yml` | every PR (+ called by deploy) | `npm ci`, typecheck, tests, muscle-atlas check, API bundle, Android JS bundle |
| `deploy.yml` | push to `main`, manual | verify → **database** → **api** + **mobile**, each only if affected (manual run = all) |

| Part | Script | Does |
|---|---|---|
| database | `npm run deploy:db` | `supabase link` → `db push --remote --include-seed` → `config push` → edge functions (`--use-api`) → `npm run db:seed` once it exists → `npm run catalog:images -- --remote` (copies exercise photos the bucket lacks, about 865 the first time; fails if any can't be copied, re-run to finish; a photo its source says is gone only warns) |
| api | `npm run deploy:api` | POST Render deploy hook → Render builds `apps/api/Dockerfile` from the latest commit on `main` |
| mobile | `npm run deploy:mobile` | native fingerprint unchanged → OTA update only; changed → EAS cloud build (APK) + OTA update. Channel/env `preview` |

## What triggers what (tested 2026-12-12)

| Change | db | api | mobile |
|---|---|---|---|
| `apps/api/**` or an api-only dependency | – | ✓ | – |
| `apps/mobile/**` or a mobile-only dependency | – | – | ✓ |
| `packages/shared/**` or a shared dependency | – | ✓ | ✓ |
| `supabase/**`, `data/**` | ✓ | – | – |
| `deploy.yml`, `turbo.json`, manual run | ✓/all | ✓ | ✓ |
| docs only | – | – | – |

- api/mobile detection: `turbo query affected` (follows the package graph, diffs the lockfile per package).
- Mobile JS-only change → same native fingerprint → OTA only. Build number is managed by EAS (`appVersionSource: remote`), so it never changes the fingerprint.

## Manual deploy from the laptop (when Actions can't run)
1. Once: `npx supabase login`, `npx eas-cli login`, `cp .env.deploy.example .env.deploy` and fill it.
2. Push your commit (Render and EAS build from what's on GitHub / your checkout).
3. `npm run deploy` (all) or `npm run deploy:db` / `deploy:api` / `deploy:mobile`.

## Configuration

**GitHub** → repo Settings → Environments → `preview`
- Secrets: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_SECRET_KEY`, `EXPO_TOKEN`, `API_DEPLOY_HOOK_URL`, `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID`, `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET` (`deploy:db` refuses to run without these two and `API_PUBLIC_URL`)
- Variables: `SUPABASE_PROJECT_ID`, `SUPABASE_URL`, `API_PUBLIC_URL` (the Render URL; becomes Supabase's Site URL)

**EAS** (Expo) → project → Environment variables → `preview` (plain text; used by builds and updates):
`EXPO_PUBLIC_API_BASE_URL` (Render URL), `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`

**Render** (API host): defined in `render.yaml` (Blueprint, validated against Render's schema). Create once: Render → **New → Blueprint** → connect `swole-mcp` → **Deploy Blueprint**, enter `DATABASE_URL` (required: the `swole_api` role through the Supavisor pooler in transaction mode; every data route uses it, ADR 0048) and `SUPABASE_SECRET_KEY` (Supabase's admin APIs only: Storage clean-up and Auth). Then copy the service's **Deploy Hook** to `API_DEPLOY_HOOK_URL`.

## One-time setup (not automatable)
1. Expo robot token: org **swole-mcp** → Access tokens → Add robot → role **Developer** → `EXPO_TOKEN`.
2. Android keystore on EAS (CI can't create it): from `apps/mobile`, `npx eas-cli credentials -p android` → profile `preview` → new keystore.

## Rules
- Anything repeatable (migrations, seeds, catalog imports, builds) goes in a deploy script, not manual steps.
- Seeds must be idempotent (upsert by stable id) — they run on every DB deploy.
- No compatibility layer for the API still running: a migration may drop what the old API calls (instant sync, ADR 0030, drops the time-based `sync_pull`). Deploy the database and the API in one run (`deploy.yml` on main, or `npm run deploy`); between the two steps the phones' pulls fail and are retried.
