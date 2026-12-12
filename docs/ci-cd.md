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

## What triggers what (tested 2026-12-12)

| Change | db | api | mobile |
|---|---|---|---|
| `apps/api/**` or an api-only dependency | – | ✓ | – |
| `apps/mobile/**` or a mobile-only dependency | – | – | ✓ |
| `packages/shared/**` or a shared dependency | – | ✓ | ✓ |
| `supabase/**`, `data/**` | ✓ | – | – |
| `deploy.yml`, `turbo.json`, manual run | ✓/all | ✓ | ✓ |
| docs only | – | – | – |

- api/mobile detection: `turbo query affected` (Turborepo) — follows the package graph and diffs the lockfile per package.
- Mobile JS-only change → same native fingerprint → OTA update only, no rebuild. `apps/mobile/fingerprint.config.js` keeps per-run values (versionCode, `eas.json` env) out of the hash.

## Setup (GitHub → repo Settings → Environments → `preview`)

Secrets: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_SECRET_KEY`, `EXPO_TOKEN`, `API_DEPLOY_HOOK_URL`
Variables: `SUPABASE_PROJECT_ID`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `EXPO_PROJECT_ID`, `EXPO_PUBLIC_API_BASE_URL`

## One-time setup (not automatable)
1. GitHub → Settings → Environments → `preview`: add the secrets above.
2. Expo robot token: org **swole-mcp** → Access tokens → Add robot → role **Developer** → token → `EXPO_TOKEN`.
3. Android keystore on EAS (Expo docs: CI needs credentials created once interactively). From `apps/mobile`:
   `npx eas-cli@latest login`, then `npx eas-cli@latest credentials -p android` → profile `preview` → set up a new keystore. Needs `EXPO_PROJECT_ID` set in the shell.
4. API host: pick one, set `API_DEPLOY_HOOK_URL` (secret) and `EXPO_PUBLIC_API_BASE_URL` (variable); give it pull access to the GHCR image (private by default).

## Rules
- Anything repeatable (migrations, seeds, catalog imports, builds) goes in the pipeline, not manual steps.
- Seeds must be idempotent (upsert by stable id) — they run on every DB deploy.
