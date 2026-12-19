# 0026 — MCP-first: one command registry for the app, the API and agents

**Date:** 2026-12-14 · **Status:** accepted · Builds on ADR 0006 (auth), 0008 (local-first sync) · §2 (phone writes through sync_push) superseded by 0048

## Context
The user wants AI agents (Claude and others) to read their training data and write to it: templates, routines, logged workouts, later diet and sleep. In the legacy project, agent writes broke in quiet ways: a template saved without its rest timers, a routine whose warm-up sets carried the working weights. The agent's judgement was often fine; the write path lost or bent what it decided. The user can't review code, so correctness has to come from structure, not from care.

All training judgement (weights, set counts, progression, warm-ups, deloads) stays with the agent. The app makes no fitness decisions. What the app guarantees is that what an agent decided is exactly what got stored, or that nothing was stored and the agent was told why.

## Decision

### 1. One command registry in `@swole/shared`
Every action an agent (or a future client) can take is one plain object, `defineCommand({...})`:
- `name`, `title`, `description` (written for an agent: what it does, when to use it, what it returns).
- `scope`: which permission it needs (`read`, `write:workouts`, `write:templates`, `write:routines`, `write:exercises`).
- `input` and `output`: Zod schemas with `.describe()` on every field.
- `annotations`: MCP hints (read-only, destructive, idempotent).
- `run(input, ctx)`: the handler. It reads documents through `ctx` and stages writes; it never touches a database itself.

The MCP tools and the REST routes (`POST /v1/commands/<name>`) are generated from this list, and the app calls the routes through typed helpers (`CommandName`, `CommandInput<N>`, `CommandOutput<N>`, `commandPath`, `commandOutputSchema`) that come from it too. Adding diet or sleep later means adding commands; the server, MCP and permissions pick them up with no other code.

Handlers reuse the domain functions the phone already uses (`replanRoutine`, `resolveRoutine`, `exerciseSeries`, `setTypesFor`), so an agent and the app can't disagree about what a routine plan or a PR is.

### 2. Integrity guarantees (enforced by the runner, not by each command)
1. **Nothing is dropped.** Inputs are parsed strictly: an unknown or misspelt field anywhere (e.g. `rest_seconds` for `restSec`) fails the call and names the path. A set value for a column the exercise doesn't have, or a set type it doesn't offer, fails too.
2. **All or nothing.** A command's writes commit in one Postgres transaction (`command_commit`), or none do.
3. **No stale overwrites.** Updates carry the `version` the agent read; if the phone (or another agent) changed the document since, the call fails with `stale` and the current version.
4. **Retries are safe.** Every write requires an `idempotencyKey`, unique per (user, agent), so a retry after an unclear failure can't write twice: a repeat returns the first result and writes nothing, and two calls with the same key at once queue on a transaction lock, so the second replays the first. Another agent (or the app) using the same key gets its own change.
5. **Read-back.** `command_commit` compares each stored document with the one sent inside its transaction (a difference rolls back: `integrity`, nothing kept) and returns them; the runner checks the returned copies too, and a difference there is `integrity` with `detail.kept: true` (saved, read it again). Creating a document that someone else created a moment before fails with `stale`, never overwrites it.
6. **Every document is schema-valid.** Staged documents are parsed with the same `SYNC_ENTITIES` schemas the phone and sync use.
7. **Audit and undo.** Each commit writes an audit row (agent, command, input, each document before and after). `undo_change` restores the "before" documents, but only if nothing changed them since (same version check).
8. **Disconnected agents read nothing.** Restrictive SELECT policies (`may_read_own_data()`) let an agent's token read the user's rows only while that agent has an `agent_access` row, so an unexpired token kept after a disconnect reads nothing.
9. **The database only takes writes through the runner.** The runner writes with the server key, after it has checked who is calling and what they may do; every query names the user. Agents' own Supabase tokens are refused write access by restrictive RLS policies (`is_first_party()`), so a token used straight against Supabase's REST API can only read that user's rows. The app's own session keeps its RLS rights for its outbox sync (ADR 0008).

Errors are typed (`invalid` 400, `forbidden` 403, `not_found` 404, `stale`/`conflict`/`in_progress` 409, `integrity`/`internal` 500). An unexpected failure is logged and answers `internal`, which tells the agent to retry with the same key or read the document; its own message never reaches the agent.

`list_changes` pages by an opaque cursor (time + id, so changes made in the same millisecond never skip) and filters by agent; the app uses it to show older changes. `undo_change` refuses (`conflict`) a "before" document that today's schemas would refuse or change (a dropped or filled-in field) instead of writing it.

A set or exercise kept by its id keeps every field the update leaves out (type, values, rest, note, time done; note and display units); a sent field replaces. Names are stored as sent, with spaces at either end removed; a template or exercise named exactly like another of the user's is kept, with a `same_name` notice. The consent page shows where the access goes (the redirect's host), not the site an agent says it is.

Notices: a result may carry `notices` (typed: `{ code, message, path? }`) for things the agent should know but that aren't errors, such as "this template is used by routine X". Notices never block; blocking is always an error.

The phone keeps writing offline through its outbox (ADR 0008). Its documents meet the same schemas on the server (`sync_push`) and land in the same tables, so an agent sees phone changes on its next read, and the phone pulls agent changes on its next sync.

### 3. A remote MCP server on the API
- `POST /mcp` (Streamable HTTP, `@modelcontextprotocol/server` v2), stateless: a fresh MCP server per request, holding only the tools that the caller's permissions allow.
- **Sign-in is Supabase Auth's OAuth 2.1 server** (no auth code of our own): discovery, dynamic client registration, PKCE and tokens are Supabase's. Our API serves the protected-resource metadata (`/.well-known/oauth-protected-resource/mcp`) pointing to it, and answers 401 with `WWW-Authenticate` so clients find it.
- **Consent page** at `/oauth/consent` on the API host (Supabase sends the browser to Site URL + this path). The user signs in there, sees the agent's name and picks what it may do: read only, or read plus any of the four write areas. A web page, so it works from any device or browser.
- **Permissions are ours.** Supabase's OAuth server has no custom scopes, so the permissions picked on consent are stored per (user, agent) in `agent_access`. Every MCP request looks them up by the token's `client_id`: tools outside them are not even listed, and calling one anyway fails.
- **Server instructions** at connect explain units (all values SI: kg, m, s), set types, how versions and idempotency keys work, and that undo exists.

### 4. Connected agents in the app
Profile → Connected agents lists every agent the user approved at Supabase (its grant list, joined with `agent_access`): its permissions, when it last acted and its recent changes, with older ones a page at a time. An approved agent with no permissions row (consent finished at Supabase but our save failed) is listed as "No access yet" and can be given permissions there; until then it can't call anything. The user can change permissions, disconnect it (revokes its tokens at Supabase) or undo a change.

## Why not
- **Hard-coded training rules** (e.g. "warm-ups must be lighter"): the user wants the agent's judgement, not the app's. Only data-integrity checks stay.
- **Our own OAuth server:** Supabase already issues the tokens the API verifies (ADR 0006), and its OAuth server handles registration, PKCE and refresh rotation.
- **Consent inside the mobile app** (`swole://`): only works on the phone that has the app, and the hand-back to the agent's browser session is fragile. A web page works everywhere.
- **Generic "save document" tools:** an agent would have to build ids, snapshots and column lists itself, which is exactly where the legacy bugs came from. Commands take what the agent decides (exercises, sets, values, rests) and the server fills in the rest.
- **Running commands on the phone too:** possible later (the handlers are pure over `ctx`), but agents talk to the server, and the phone's offline writes already meet the same schemas.

## Limits
- Supabase access tokens are not bound to our server as their audience (no RFC 8707 resource indicator); the API accepts them only with a `client_id` claim on `/mcp` and `/v1/commands` (with the same permissions), and refuses agents' tokens on every other app route.
- Supabase's authorization-server metadata lists no `scopes_supported` we control; agents ask for no scopes and get what the user ticks on the consent page. We don't proxy that metadata.
- Changing an agent's permissions applies on its next request; disconnecting it revokes its grant at Supabase and removes its permissions, so its current token fails on its next call.
- A workout running on the phone can't be changed or deleted by an agent (`in_progress`): the phone holds it until it finishes.
- Agent writes and the phone's outbox meet with last-write-wins on `updatedAt` (ADR 0008). The runner stamps every write after the newest stored version, and an agent's update needs the current version, so an agent can't overwrite a newer phone edit it hasn't read. A phone edit made offline before the agent's write and synced after it still wins by time.
- Hosted Site URL: `npm run deploy:db` sets it to `API_PUBLIC_URL` through the CLI's `SUPABASE_AUTH_SITE_URL` override (config.toml keeps `swole://` for local). Check it in the dashboard after the first deploy.
- The SDK's own input check is bypassed (tools list zod's JSON Schema, the runner parses), so every error an agent sees has one format.
