# CI/CD

One stage only: **preview**. A merge to `main` deploys everything that changed: database, API, app. Nobody runs a step by hand, the first deploy included (ADR 0061).
All logic is in `scripts/deploy/*.mjs`; the workflow only says where, when and with which keys it runs, so another CI can run the same scripts.

| Workflow | When | Does |
|---|---|---|
| `ci.yml` | every PR; every push to a `claude/` branch (+ called by deploy) | `npm ci`, typecheck, tests, muscle-atlas check, API bundle, Android JS bundle. Has no keys |
| `deploy.yml` | push to `main`; manual run on `main` | `ci.yml`, then the steps below in order, each with only the keys it uses |
| `device.yml` | a push to a `claude/` branch that changes native code, the app's pictures, signing in, any feature's screens, the UI kit, a migration or the 3D body; manual run | builds the real Android app and uses it on an emulator against the whole stack on that machine, with a made-up account; seven rounds side by side: the screens, the settings (also on a narrow phone with large text, and a new account's onboarding) and hours away (`scripts/device/round.sh`), the updates from builds 11 and 12, updates of the app itself, and a new build installed from inside it; pictures in the run's `device-screens`, `device-settings` and `device-away` artifacts. Has no keys |
| `look.yml` | a push to a `claude/` branch that changes `scripts/device/look.mjs`; manual run | a few pictures while a look is being settled: puts this commit's screens into the last app `device` built, so it takes minutes. Not a check: native code stays as built. Has no keys |
| `app-build.yml` | after a deploy; manual run on `main` | follows the newest app build on Expo to its end, then puts its APK and `latest.json` (what it is, what is new) on this repo's Releases page, where every installed app finds it (ADR 0085). Fails when the build did; a build is released once |
| `recent-saves.yml` | manual run on `main` only | Reads what the server answered to the 20 newest saves (command, status, a refusal's type; nothing that was saved). Changes and deploys nothing |
| `swolegpt-import.yml` | manual run on `main` only | Says who may bring a SwoleGPT account over (ADR 0117): usernames, `everyone` or `nobody`. Sets the API's two variables on Render and starts the code that is live again with them; if Render says that didn't start, they go back as they were. Refuses while a deploy is on its way; running it again is always safe. Prints no name, id or address |

**A crash that is the emulator's, not the app's.** About one start in a hundred of an app older than build 14 on an x86_64 emulator ends with
`Fatal signal 11 (SIGSEGV), code 2 (SEGV_ACCERR)` on the main thread, its frames in `libhermesvm.so` down to `hoost_make_fcontext`: Android's own
memory check (GWP-ASan) loses its way while the UI runtime compiles JavaScript
([reanimated#10960](https://github.com/software-mansion/react-native-reanimated/issues/10960); not seen on arm64). From build 14 the app says no to
that check (`gwpAsanMode`, ADR 0116). Never set a `libc.debug.gwp_asan.*` property on the test phone: any value of it, however rare, overrules the
app's no and brings the check back in one start of 256. A fatal signal in build 14 or later is a fault to find.

| Step | Script | Does |
|---|---|---|
| Keys | `deploy:check` | names every missing key at once, before anything is touched |
| App settings | `deploy:app-settings` | writes Expo's `preview` variables if they differ. First, so a refusal stops the deploy while the live server still answers the installed app |
| Database | `deploy:db` | a private, checked backup before a migration that moves or drops stored data, or changes how it is deleted (below) → `supabase db push --include-seed` (migrations and seeds it doesn't have) → `config push` (auth settings from `supabase/config.toml`, Site URL = Render's address) → edge functions |
| API | `deploy:api` | makes Render's service what `render.yaml` says (branch, auto-deploy, variables) → deploys this exact commit if the API or a variable changed since the one that is **live**, or the last deploy failed → waits until it is live and `/health/database` says it reaches its database (one that doesn't is deployed again) |
| App | `deploy:mobile` | an EAS cloud build (APK) if native code changed, else an over-the-air update |
| Exercise photos | `deploy:photos` | copies the ones the bucket lacks (about 865 the first time). Last, so a slow source holds nothing back; if some fail, the next run copies the rest |

Every step looks at what is there and does only what is missing, so a failed run is fixed by running it again, and the next merge catches up on whatever a failed one left.

## What was one-time and now isn't
- **The old app's tables.** The 12 old migrations stay in the repo. `20261219000000_archive_old_app.sql` moves the old tables, rows and all, from `public` to the schema `old_app`, where no role, Data API or trigger reaches them; deleting an account still deletes its old rows. The relational schema (`20261220000000_baseline.sql`) follows. A plain `db push` does it, on the hosted database and on a new one alike. Dropping `old_app` is a later migration, when the owner says so.
- **The measurement tables before ADR 0073.** `20261225100000_body_measurements.sql` copies every weigh-in, tape reading and height into `app.body_measurements`, checks the count, and moves the old tables to the schema `old_measurements`, out of everyone's reach; deleting an account deletes its rows there. Dropping them is a later migration, once the owner says so.
- **The backup before it** (`backup.mjs`). When a migration still to come moves or drops what people entered, or replaces what deletes it (listed in `REWRITES`; a test fails when one is missing from it), the database is dumped to the private bucket `database-backups` (Supabase → Storage), read back, compared, and its row counts checked against the live tables. If any of that fails, the deploy stops before the first migration. On other deploys it does nothing. Never in Actions artifacts or logs: it holds sign-in accounts.
- **The API's database login** (`api-login.mjs`). If Render's `DATABASE_URL` is missing or its password is refused, a new password is made, given to the database as a SCRAM verifier, tried, and set on Render. Otherwise nothing changes. The URL asks for TLS.

## What triggers what

| Change | Database | API | App |
|---|---|---|---|
| any merge | checks, applies what is new | checks its settings | an update, at least |
| `apps/api`, `packages/shared`, their dependencies, `.dockerignore`, `tsconfig.base.json`, root `package.json`, a Render variable | | new deploy | |
| native code, Expo config or a native dependency | | | a new build; the apps offer it once it is on the Releases page |

- "API changed" is Turborepo's `query affected` between the commit that is live on Render and this one.
- The build number is managed by EAS (`appVersionSource: remote`), so it never changes the native fingerprint.

## Keys
All six go in one place, once: GitHub → this repo → **Settings** → **Environments** → **preview** → **Environment secrets** → **Add environment secret**. Name exactly as below, then the value. A key can't be in the repo; nothing else is typed by hand. `deploy:check` tests each one on every deploy, before anything changes, and names all that are missing or refused. It can't see whether a key may write, so give exactly these permissions.

**`SUPABASE_ACCESS_TOKEN`** · supabase.com → avatar → **Account preferences** → **Access Tokens** → **Generate new token**
- Name: `swole deploy`. Expiry: your choice; when it lapses, deploys stop at the first step and say so.
- Limited to this one project (not yet used for a whole deploy): **Resource access** → **Project** → Swole's organization and project, then under **Permissions**, all else left at none:
  - **Read and write**: Project settings, Database, Auth config, Data API config, Storage config.
  - **Read only**: Connection pooling, Database config, SSL enforcement, Network restrictions, Realtime config, API keys, API key secrets, Add-ons.
  - Why: linking (Project settings, Connection pooling), SQL (Database), `config push` (the config ones; it writes auth, data API and storage settings, and Supabase asks for Project settings too to write auth), photos and backups in Storage (API keys and their secrets). Migrations and dumps go in with the database password. If `supabase/config.toml` ever sets `db.settings`, `db.ssl_enforcement` or `db.network_restrictions`, that one needs Read and write as well; database webhooks need Database webhooks. A function under `supabase/functions` needs Edge Functions at Read and write.
  - `deploy:check` tries every read and whether the SQL may write. It can't try the four other writes without writing.
- Or full access: **Resource access** → **Create legacy token**. It works for everything here and reaches every project in the account.
- A token's permissions can't be changed later: make a new one and replace it here.
- Signed in as an Owner or Administrator of the project's organization.

**`SUPABASE_DB_PASSWORD`** · supabase.com → the project → **Database** → **Settings** → **Database password**
- The password itself, not a connection string. If it's lost, **Reset database password** makes a new one; nothing deployed uses the old one.

**`SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID`** and **`SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET`** · console.cloud.google.com → the project with Swole's sign-in → **APIs & Services** → **Credentials** → the OAuth 2.0 client of type **Web application**
- Client id: ends in `.apps.googleusercontent.com`. Secret: that same client's. If the old one can't be shown, **Add secret** makes another.
- Authorized redirect URIs must list `https://sjkksxssjrkdbgrjtots.supabase.co/auth/v1/callback`. No scopes to choose here.
- The same two values are in Supabase → **Authentication** → **Sign In / Providers** → **Google**, if sign-in with Google works today.

**`RENDER_API_KEY`** · dashboard.render.com → **Account Settings** → **API Keys** → **Create API key**
- Name: `swole deploy`. Workspace: the one with the service `swole-mcp`.
- Permissions, all else left clear: **Services** → services and configuration: Read & write; environment variables and secret files: Read & write. **Deploys** → Run (it includes viewing them).
- Used for: finding the service, its branch and auto-deploy setting, its variables, starting a deploy and watching it.

**`EXPO_TOKEN`** · expo.dev → organization **swole-mcp** → **Settings** → **Access tokens** → **Add robot**, then **Create token** for it
- Robot name: `swole deploy`. Role: **Developer**.
- Used for: reading and starting builds, publishing updates, and writing four public variables in the `preview` environment if they differ from the repo's.

**The Firebase key at Expo**, not a GitHub secret · without it no notification the server sends reaches an Android phone. The deploy's "Keys" step says whether it is there.
1. console.firebase.google.com → the app's project → **Settings** → **Service accounts** → **Generate new private key** → **Generate key**. Keep the file out of this repo.
2. expo.dev → the project → **Project settings** → **Credentials** → **Android** → `com.swolemcp.app` → **FCM V1 service account key** → **Add a service account key** → upload the file → **Save**.

No GitHub variables are used, and `API_DEPLOY_HOOK_URL` and `SUPABASE_SECRET_KEY` are no longer read from GitHub: the Supabase project, its public key and the service's name are read from `render.yaml`, the API's address from Render.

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
