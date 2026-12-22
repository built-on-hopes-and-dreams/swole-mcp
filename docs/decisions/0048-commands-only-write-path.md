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

## Amendment 2026-12-22: the app's server-only commands are mutations of its sync client
**Context.** The phone sent `runsOn: 'server'` writes (`set_username`, from onboarding's first step) to `POST /v1/commands/<name>`. The runner takes only agents' writes and the app's reads there ("The app sends its changes through /v1/sync/push"), and an app change set needs its client's mutation id (`change_sets` checks `(actor_kind = 'app') = (client_mutation_id is not null)`), so choosing a username always failed, and onboarding with it: `complete_onboarding` runs on the phone and needs the username in the mirror. A taken name was also refused as a bare `conflict` ("That already exists."), so the screen's "That username was just taken" never showed.

**Decision.**
- `runsOn: 'server'` says only where the handler runs: the phone can't run it (a username unique across accounts, a friend's rows), so it shows no preview and the caller waits for the server's answer. It is not a second write path. **An app write is always a numbered mutation of its sync client through `POST /v1/sync/push`** (build spec §5.2): one order per client, exactly once by `last_mutation_id`, an app change set in `sync.change_sets` with its client id and mutation id, kept 90 days, pulled back through the change log like any other. `/v1/commands` stays agents' writes and every caller's reads. (§7.3's single `runCommand` is two functions in the code, `runCommand` for agents and reads and `runMutation` for the app; both run the same handlers through the same writer.)
- **`engine.online(name, input)`** (`apps/mobile/src/data/engine.ts`): syncs first and throws the sync's failure if the server is out of reach, so nothing is numbered then; otherwise queues the command as the next mutation with no local writes, its change id held in the engine's in-memory awaited set (never stored, so after the app is killed no caller is left and a later refusal is listed), syncs (what was queued before it goes first), and resolves with `{ changeId, seq, notices }` once the pull has acknowledged it, so its rows are in the mirror. A refusal is thrown as a `CommandError` and, since its caller showed it, is not listed under "Couldn't sync". If the connection fails after it is numbered, the failure is thrown, it leaves the awaited set, and it goes with the next sync: the server may already have it, a resend of the same mutation is answered `duplicate` with the stored outcome, and a later refusal is listed like any other command's. If the server committed it but the pull failed, it syncs once more and resolves if the rows arrived; otherwise it throws `SavedNotShownError` (saved, not shown yet), and its caller treats the change as made (Basics locks the username). A mutation id once given is never withdrawn, because a lost answer may hide a commit. `SyncTransport.command` is gone.
- **A constraint named `<table>__<column>__<rule>` gives a refusal `detail.path = [column]` and `detail.reason = rule`** (runner `commandErrorOf`). The username's unique constraint is `profiles__username__taken`, so a taken name is `conflict` with reason `taken`, which onboarding's first step shows as "That username was just taken".

**Why.** The design's one write path covers the app's server-only writes too: the client's numbering is what makes an app change exactly once and ordered with the rest of its queue, and the change log, not a direct answer, is how the phone learns the result, so a username set from one phone reaches its other phones and the profile row's `version` like any edit. A separate app write door would need its own idempotency and its own place in the client's order.

**Consequences.** Onboarding's first step saves the username through `engine.online('set_username')` (`useUpdateProfile`) and waits as before; Profile's Account screen shows it fixed. Tests: `apps/api/src/profile/profile-sql.test.ts` (the push over HTTP, the duplicate, the pull, the named refusal), `apps/mobile/src/data/engine-sql.test.ts` (onboarding finishes on the phone; refusal, offline and a lost answer), `apps/mobile/src/data/engine.test.ts` (the mutation's place in the order, without Postgres).
