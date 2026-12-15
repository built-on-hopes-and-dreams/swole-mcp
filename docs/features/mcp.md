# Agents (MCP) and Connected agents

**Status:** done (API, consent page, app screen) · **Owner area:** shared, api, db, mobile

## What
AI agents (Claude and others) connect to Swole as a custom MCP connector at `<API URL>/mcp`, sign in on a web page, and read or change the user's training through typed commands. The user sees, limits, undoes and disconnects them under Profile → Connected agents. ADR 0026.

## Where
- shared: `packages/shared/src/commands/*` (every command: schemas, scope, handler), `agents.ts` (consent + Connected agents contracts)
- api: `commands/runner.ts` (checks, retries, commit), `commands/store.ts`, `mcp/routes.ts` (`/mcp`, metadata), `oauth/*` (consent page, `/oauth/approve`), `agents/routes.ts` (`/v1/agents`), `commands/routes.ts` (`/v1/commands/<name>`)
- db: `supabase/migrations/20261214155654_mcp_commands.sql` (`agent_access`, `agent_changes`, `command_commit`), `…155904_agent_tokens_profile_read_only.sql`; `supabase/config.toml` `[auth.oauth_server]`
- mobile: `app/(app)/(main)/profile/agents/*`, `features/agents/*`, `ui/ToggleRow.tsx`, `api/client.ts` `command()`

## Decisions
- Sign-in, registration and tokens are Supabase Auth's OAuth 2.1 server; permissions per agent are ours (`agent_access`), picked on consent, looked up on every call.
- One runner for every write: strict input, permission, version, idempotency key, all-or-nothing commit with an audit row that undo uses.
- The app uses the same commands (undo, older changes) through `/v1/commands`.
- Every write requires an idempotency key (per agent); kept sets and exercises keep fields an update leaves out; disconnected agents' tokens read nothing; unexpected failures answer `internal`.

## Gotchas
- Agent sign-in can't be tried locally: local Site URL is `swole://` (config.toml), so the consent hand-off only works on a deployed API.
- `deploy:db` refuses to start without the Google client id and secret and `API_PUBLIC_URL` (an https origin, no path or slash), since it pushes auth config every time.
- Hosted Site URL must be the API URL (`API_PUBLIC_URL`, set by `deploy:db`): Supabase sends agents' sign-in to Site URL + `/oauth/consent`. The API root forwards `?code=` there when a sign-in falls back to Site URL.
- The API needs `SUPABASE_SECRET_KEY` (Render env; local `npm run db:status` → "Secret"), or every agent route fails.
- The SDK's input check is bypassed on purpose (`listedOnly`); the runner returns `{ error, message, detail }`.
- A workout running on the phone answers `in_progress` to agents.
- Agent changes reach the phone on its next pull (foreground, write, or 60 s); an undo from the app pulls at once (`sync.refresh`).
- Tests: `apps/api/src/mcp/routes.test.ts` and `db/commands-sql.test.ts` run every migration on a throwaway Postgres (skip without Postgres binaries).
