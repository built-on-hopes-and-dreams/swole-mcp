# CI/CD

One stage only: **preview**. No prod/staging split. Push to `main` = deploy.

| Workflow | When | Does |
|---|---|---|
| `ci.yml` | every PR (+ called by deploy) | `npm ci`, typecheck, tests, muscle-atlas check, API bundle, Android JS bundle |
| `deploy.yml` | push to `main`, manual | verify → **database** → **api** + **mobile**, each only if its files changed (manual run = all) |

- **database**: `supabase link` → `db push --remote --include-seed` → deploy edge functions (`--use-api`, no Docker) → `npm run db:seed` (idempotent reference-data upsert, e.g. exercise catalog) once that script exists.
- **api**: Docker image (single esbuild bundle) → `ghcr.io/<repo>/api:{sha-…,preview}` → POST deploy hook.
- **mobile**: EAS native fingerprint. New native code → `eas build` (APK, `preview` profile). Always → `eas update` (OTA) to channel `preview`.
- Missing config → job warns and skips (pipeline stays green while services are being set up). Deploys queue, never cancel.

## Setup (GitHub → repo Settings → Environments → `preview`)

Secrets: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_SERVICE_ROLE_KEY`, `EXPO_TOKEN`, `API_DEPLOY_HOOK_URL`
Variables: `SUPABASE_PROJECT_ID`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `EXPO_PROJECT_ID`, `EXPO_PUBLIC_API_BASE_URL`

## Rules
- Anything repeatable (migrations, seeds, catalog imports, builds) goes in the pipeline, not manual steps.
- Seeds must be idempotent (upsert by stable id) — they run on every DB deploy.
