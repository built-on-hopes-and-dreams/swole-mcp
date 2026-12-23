# CI/CD

One stage only: **preview**. A merge to `main` deploys everything that changed: database, API, app. Nobody runs a step by hand, the first deploy included (ADR 0061).
All logic is in `scripts/deploy/*.mjs`; the workflow only says where, when and with which keys it runs, so another CI can run the same scripts.

| Workflow | When | Does |
|---|---|---|
| `ci.yml` | every PR (+ called by deploy) | `npm ci`, typecheck, tests, muscle-atlas check, API bundle, Android JS bundle. Has no keys |
| `deploy.yml` | push to `main`; manual run on `main` | `ci.yml`, then the steps below in order, each with only the keys it uses |

| Step | Script | Does |
|---|---|---|
| Keys | `deploy:check` | names every missing key at once, before anything is touched |
| Database | `deploy:db` | a private, checked backup while the old app is still in place (below) → `supabase db push --include-seed` (migrations and seeds it doesn't have) → `config push` (auth settings from `supabase/config.toml`, Site URL = Render's address) → edge functions |
| API | `deploy:api` | makes Render's service what `render.yaml` says (branch, auto-deploy, variables) → deploys this exact commit if the API changed since the one that is **live** → waits until it is live and `/health` answers |
| App | `deploy:mobile` | writes Expo's `preview` variables → an EAS cloud build (APK) if native code changed, else an over-the-air update |
| Exercise photos | `deploy:photos` | copies the ones the bucket lacks (about 865 the first time). Last, so a slow source holds nothing back; if some fail, the next run copies the rest |

Every step looks at what is there and does only what is missing, so a failed run is fixed by running it again, and the next merge catches up on whatever a failed one left.

## What was one-time and now isn't
- **The old app's tables.** The 12 old migrations stay in the repo. `20261219000000_archive_old_app.sql` moves the old tables, rows and all, from `public` to the schema `old_app`, where no role, Data API or trigger reaches them; deleting an account still deletes its old rows. The relational schema (`20261220000000_baseline.sql`) follows. A plain `db push` does it, on the hosted database and on a new one alike. Dropping `old_app` is a later migration, when the owner says so.
- **The backup before it** (`backup.mjs`). While the old tables are still in `public`, the database is dumped to the private bucket `database-backups` (Supabase → Storage), read back, compared, and its row counts checked against the live tables. If any of that fails, the deploy stops before the first migration. Afterwards it does nothing. Never in Actions artifacts or logs: it holds sign-in accounts.
- **The API's database login** (`api-login.mjs`). If Render's `DATABASE_URL` is missing or its password is refused, a new password is made, given to the database as a SCRAM verifier, tried, and set on Render. Otherwise nothing changes. The URL asks for TLS.

## What triggers what

| Change | Database | API | App |
|---|---|---|---|
| any merge | checks, applies what is new | checks its settings | an update, at least |
| `apps/api`, `packages/shared`, their dependencies, `.dockerignore`, `tsconfig.base.json`, root `package.json`, a Render variable | | new deploy | |
| native code, Expo config or a native dependency | | | new APK to install from expo.dev |

- "API changed" is Turborepo's `query affected` between the commit that is live on Render and this one.
- The build number is managed by EAS (`appVersionSource: remote`), so it never changes the native fingerprint.

## Keys
GitHub → Settings → Environments → `preview` → secrets. This is the only thing typed by hand, once each: a key can't be in the repo.

| Secret | From |
|---|---|
| `SUPABASE_ACCESS_TOKEN` | Supabase → Account → Access Tokens |
| `SUPABASE_DB_PASSWORD` | Supabase → project → Database → Settings |
| `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID`, `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET` | Google Cloud → Credentials → the web OAuth client |
| `RENDER_API_KEY` | Render → Account Settings → API Keys |
| `EXPO_TOKEN` | Expo org → Access tokens → robot, role Developer |

No GitHub variables are used: the Supabase project, its public key and the service's name are read from `render.yaml`, the API's address from Render.

**In a public repo:** a pull request, from a fork too, runs `ci.yml` alone, with no keys and a read-only token. The `deploy` job runs only on `main`. Actions are pinned to a commit. Set once in GitHub, since a workflow can't change its own repo's settings: environment `preview` → deployment branches → `main` only; Actions → approval for all outside contributors; protect `main` from force-pushes.

## By hand from a laptop (when CI can't run)
`cp .env.deploy.example .env.deploy`, fill it, have Docker running (`supabase db dump`), push the commit, then `npm run deploy` (or one `deploy:*` step). Same scripts, same order.

## Made once, outside the repo
These exist already; a new project needs them again. Render service: New → Blueprint → this repo (`render.yaml`), with `SUPABASE_SECRET_KEY` entered there. Android keystore: `npx eas-cli credentials -p android` in `apps/mobile` (EAS makes it, only interactively). The Supabase project, the Expo project and the Google OAuth client.

**EAS**, optional, by hand: `EXPO_PUBLIC_GRIEVANCE_CONTACT`, `EXPO_PUBLIC_PRIVACY_POLICY_URL` in the `preview` environment.

**Local API:** `apps/api/.env` (`.env.example`).

## Rules
- Anything repeatable (migrations, seeds, catalog imports, builds) goes in a deploy script, not manual steps.
- Seeds must be idempotent (upsert by stable id) — they run on every DB deploy.
- No compatibility layer for the API still running: a migration may drop what the old API calls (instant sync, ADR 0030, drops the time-based `sync_pull`). Deploy the database and the API in one run (`deploy.yml` on main, or `npm run deploy`); between the two steps the phones' pulls fail and are retried.
