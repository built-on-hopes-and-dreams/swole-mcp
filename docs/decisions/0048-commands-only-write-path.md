# 0048 — Commands are the only write path, on the phone and on the server

**Date:** 2026-12-19 · **Status:** accepted (branch claude/relational-schema; built in stages) · **Supersedes:** 0026 §2 ("the phone writes through sync_push") and its "running commands on the phone: later" · **Builds on:** 0026, 0047

## Context
The app saved through sync push (last write wins, rules inside each app store) and agents saved through shared commands (versions, their own rules). The two disagreed: duplicate template names, and deleting a template used by a routine warned agents only. Rules were also copied in ten app stores.

## Decision
- **Every change by anyone is a shared command** (`defineCommand` in `packages/shared`). The phone runs it optimistically on its mirror (`LocalTx`) and the server runs it authoritatively (`PgTx`): one handler, one rule set.
- **The database refuses any write outside a command.** `sync.stamp` (BEFORE) raises `write outside a command` when no change set is open; `sync.log` (AFTER) records the stored row. Seeds, sign-up and account deletion run with `swole.purging = on` and are neither stamped nor logged.
- **The API connects as `swole_api`** (login role, no BYPASSRLS) through postgres.js on `DATABASE_URL`; every unit of work is one transaction that first calls `sync.begin(owner, actor kind, actor id, actor name, scopes, change set, client)`. RLS generated from the registry applies to every query; MCP is the only agent door.
- **Agents stay strict** (`version`, else `stale`; required idempotency key). **App editors save fine-grained commands diffed against the draft's base** (`planEdits`), never whole aggregates, so an agent's concurrent row is never deleted by a save.
- **Column writers:** columns only some actor kinds may set (today: a nutrition plan's `confirmed_*`, app only) are listed in the registry and guarded by a trigger.
- **The running workout is rows** (`ended_at is null`); agents read it and get `in_progress` on a write.

## Why
One write path makes "the app and agents can't disagree" structural rather than a convention someone can forget.

## Consequences
- `apps/api/src/commands/store.ts`, `pg-command-store.ts`, the supabase-js stores and the app's per-entity stores are replaced by `PgTx`, the generic writer and `LocalTx`.
- Commands declare `runsOn` (`both` or `server`), `actors`, `scope` and an optional `coalesceKey`.
