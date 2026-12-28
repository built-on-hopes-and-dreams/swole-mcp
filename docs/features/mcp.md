# Agents (MCP) and Connected agents

**Status:** done (relational model, branch claude/relational-schema) · **Owner area:** shared, api, db, mobile

## What
AI agents (Claude and others) connect to Swole as a custom MCP connector at `<API URL>/mcp`, sign in on a web page, and read or change the user's training through the same commands the app runs (ADR 0026, 0048). The user sees, limits, undoes and disconnects them under Profile → Connected agents, and every open screen shows an agent's change the moment it lands ("Claude edited", ADR 0030).

## Where
- shared: `packages/shared/src/commands/*` (every command: input, scopes, actors, handler; `AGENT_COMMANDS` are the MCP tools), `agents.ts` (consent and Connected agents contracts), `db/registry.ts` (which agent scope writes each table)
- api: `commands/runner.ts` (`runCommand` for agents and the app's reads, `runMutation` for every app write: its pushes, server-only commands included), `commands/routes.ts` (`/v1/commands/<name>`), `mcp/routes.ts` (`/mcp`, server instructions, metadata), `oauth/*` (consent page, `/oauth/approve`), `agents/routes.ts` + `store.ts` (`/v1/agents`, `app.access_grants`)
- db: `supabase/migrations/20261220000000_baseline.sql`: `app.access_grants` + `access_grant_scopes` (permissions per agent), `sync.change_sets` + `change_rows` (audit, idempotency, undo), `app.touch_access_grant`; `supabase/config.toml` `[auth.oauth_server]`
- mobile: `app/(app)/(main)/profile/agents/*`, `features/agents/*` (list, permissions, change list, undo), live marks in `data/marks.ts`

## Decisions
- Sign-in, registration and tokens are Supabase Auth's OAuth 2.1 server; permissions per agent are ours (`access_grants`), picked on consent and checked on every call. RLS checks the agent's scope per table (registry `writeScope`, privacy read classes, ADR 0050).
- One runner for every caller: strict input, scope, version (a change number as a string), idempotency key (required for agents), all-or-nothing commit; the answer holds what is stored, read back in the same transaction (ADR 0062); every row written is logged in the change set that undo uses.
- A refused agent write is kept as a rejected change set without its key: the audit shows it and a retry runs again.
- `list_changes` shows agents' change sets of the last 2 years (owner's answer O1; app change sets keep 90 days); `undo_change` puts one back if nothing changed since, nothing another change wrote refers to a row it would delete, and (past the log horizon) the stored rows show no later change. The phone queues an undo of an agent's change (`engine.queue`).
- A change set has a read class (its command's area, raised by the rows it wrote): an agent sees, lists and undoes only change sets of classes it may read.
- The tool list follows the grant as stored at that moment, and `/mcp` keeps no session, so it can't tell an agent that its list changed: after a permission is switched on, an agent may go on with the list it has until it asks again.
- Permissions ticked quickly in the app are saved in order; the list is read again only after the last one (`features/agents/edits.ts`), or an answer from between two would drop one.
- A write scope is granted only with the read scope it requires (`app.agent_scopes.requires`, checked by the database at commit); the routes answer 400 `scope_requires`.
- Template names follow one rule for app and agents: a duplicate is renamed ("Push 2") with a notice (O3).
- Fine-grained editor commands are app-only except `rename_template` and `copy_template`; agents use the whole-document commands under their version check.

## Gotchas
- Agent sign-in can't be tried locally: local Site URL is `swole://` (config.toml), so the consent hand-off only works on a deployed API.
- `deploy:db` refuses to start without the Google client id and secret and `API_PUBLIC_URL` (an https origin, no path or slash), since it pushes auth config every time.
- Hosted Site URL must be the API URL (`API_PUBLIC_URL`, set by `deploy:db`): Supabase sends agents' sign-in to Site URL + `/oauth/consent`. The API root forwards `?code=` there when a sign-in falls back to Site URL.
- The API needs `SUPABASE_SECRET_KEY` (OAuth grants, storage clean-up, account deletion) and `DATABASE_URL` (role `swole_api`).
- The SDK's input check is bypassed on purpose (`listedOnly`); the runner returns `{ error, message, detail }`.
- A workout running on the phone answers `in_progress` to agents.
- An agent's change reaches the phone at once through the live signal (it pulls); its rows light the marks from the pull's `by` and `cols`.
- Tests: `apps/api/src/mcp/routes.test.ts`, `commands/runner-sql.test.ts`, `sync/protocol-sql.test.ts` run on the harness Postgres (skip without Postgres binaries).
