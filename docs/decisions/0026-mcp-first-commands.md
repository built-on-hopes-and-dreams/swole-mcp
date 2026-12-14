# 0026 — MCP-first: one command registry for the app, the API and agents

**Date:** 2026-12-14 · **Status:** accepted · Builds on ADR 0006 (auth), 0008 (local-first sync)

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

The MCP tools, the REST routes (`POST /v1/commands/<name>`) and their typed client are all generated from this list. Adding diet or sleep later means adding commands; the server, MCP and permissions pick them up with no other code.

Handlers reuse the domain functions the phone already uses (`replanRoutine`, `resolveRoutine`, `exerciseSeries`, `setTypesFor`), so an agent and the app can't disagree about what a routine plan or a PR is.

### 2. Integrity guarantees (enforced by the runner, not by each command)
1. **Nothing is dropped.** Inputs are parsed strictly: an unknown or misspelt field anywhere (e.g. `rest_seconds` for `restSec`) fails the call and names the path. A set value for a column the exercise doesn't have, or a set type it doesn't offer, fails too.
2. **All or nothing.** A command's writes commit in one Postgres transaction (`command_commit`), or none do.
3. **No stale overwrites.** Updates carry the `version` the agent read; if the phone (or another agent) changed the document since, the call fails with `stale` and the current version.
4. **Retries are safe.** Every write takes an optional `idempotencyKey`; a repeat returns the first result and writes nothing.
5. **Read-back.** Every write returns the stored documents as read back from the database after the commit, and the runner checks them against what the handler staged.
6. **Every document is schema-valid.** Staged documents are parsed with the same `SYNC_ENTITIES` schemas the phone and sync use.
7. **Audit and undo.** Each commit writes an audit row (agent, command, input, each document before and after). `undo_change` restores the "before" documents, but only if nothing changed them since (same version check).
8. **RLS is the backstop.** Agent calls run as the user (their own Supabase token), so Postgres row-level security applies under everything above.

Notices: a result may carry `notices` (typed: `{ code, message, path? }`) for things the agent should know but that aren't errors, such as "this template is used by routine X". Notices never block; blocking is always an error.

The phone keeps writing offline through its outbox (ADR 0008). Its documents meet the same schemas on the server (`sync_push`) and land in the same tables, so an agent sees phone changes on its next read, and the phone pulls agent changes on its next sync.

### 3. A remote MCP server on the API
- `POST /mcp` (Streamable HTTP, `@modelcontextprotocol/server` v2), stateless: a fresh MCP server per request, holding only the tools that the caller's permissions allow.
- **Sign-in is Supabase Auth's OAuth 2.1 server** (no auth code of our own): discovery, dynamic client registration, PKCE and tokens are Supabase's. Our API serves the protected-resource metadata (`/.well-known/oauth-protected-resource/mcp`) pointing to it, and answers 401 with `WWW-Authenticate` so clients find it.
- **Consent page** at `/oauth/consent` on the API host (Supabase sends the browser to Site URL + this path). The user signs in there, sees the agent's name and picks what it may do: read only, or read plus any of the four write areas. A web page, so it works from any device or browser.
- **Permissions are ours.** Supabase's OAuth server has no custom scopes, so the permissions picked on consent are stored per (user, agent) in `agent_access`. Every MCP request looks them up by the token's `client_id`: tools outside them are not even listed, and calling one anyway fails.
- **Server instructions** at connect explain units (all values SI: kg, m, s), set types, how versions and idempotency keys work, and that undo exists.

### 4. Connected agents in the app
Profile → Connected agents lists each agent (Supabase's grant list, joined with `agent_access`): its permissions, when it last acted and its recent changes. The user can change permissions, disconnect it (revokes its tokens at Supabase) or undo a change.

## Why not
- **Hard-coded training rules** (e.g. "warm-ups must be lighter"): the user wants the agent's judgement, not the app's. Only data-integrity checks stay.
- **Our own OAuth server:** Supabase already issues the tokens the API verifies (ADR 0006), and its OAuth server handles registration, PKCE and refresh rotation.
- **Consent inside the mobile app** (`swole://`): only works on the phone that has the app, and the hand-back to the agent's browser session is fragile. A web page works everywhere.
- **Generic "save document" tools:** an agent would have to build ids, snapshots and column lists itself, which is exactly where the legacy bugs came from. Commands take what the agent decides (exercises, sets, values, rests) and the server fills in the rest.
- **Running commands on the phone too:** possible later (the handlers are pure over `ctx`), but agents talk to the server, and the phone's offline writes already meet the same schemas.

## Limits
- Supabase access tokens are not bound to our server as their audience (no RFC 8707 resource indicator); the API accepts them only with a `client_id` claim on `/mcp`.
- Changing an agent's permissions applies on its next request; revoking it ends its sessions at Supabase at once.
