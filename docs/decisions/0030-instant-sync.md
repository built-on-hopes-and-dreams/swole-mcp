# 0030 — Instant sync: change numbers, a live signal per user, live editors

**Date:** 2026-12-17 · **Status:** proposed (branch claude/instant-sync, not merged; not verified on a device)

## Decision
- **Change numbers, not times.** Every synced row gets `sync_seq`, a per-user number from `public.sync_state` taken by a trigger (`sync_stamp`) with a row lock held to commit, so numbers follow commit order. All rows of one transaction share one number. `sync_pull(after_seq, after_key, max_rows)` pages by `(sync_seq, key)`. Replaces ADR 0021's pull settle window: the old 30-second hold-back (rows changed in the last 30 s were hidden from pulls so slow commits weren't skipped) is gone. The pull cursor is `{v:2, seq, key}`; an old `{at, key}` cursor restarts the pull from the beginning (last-write-wins makes that safe).
- **One live signal per user.** The same trigger sends one Supabase Realtime Broadcast per transaction per user (`live_signal` → `realtime.send`), private topic `user:<id>`, event `sync`, payload `{seq}`. It carries no data: the phone pulls through the usual path. A failing send raises a warning and never fails the write. Agents (MCP), the API and the phone all write through the same tables, so every source signals.
- **Channel policy.** `realtime.messages` select policy: own topic only, broadcast only, first-party tokens only (agent tokens can't listen).
- **Phone: one generic live layer** (`data/live.ts`): opens the user's channel only while the app is in front, validates payloads against `LIVE_EVENTS` (shared), dispatches by event, and fires `onCatchUp` on coming to the front and on every (re)join. UserScope wires `sync` and catch-up to `sync.refresh()` (pull now, whatever the minute throttle). A feature adds an event to `LIVE_EVENTS` and calls `live.on` (`social` is reserved for the friends feed).
- **Live editors, generic.** `liveDraftState` (pure) + `useLiveDraft` (hook): an editor gives the stored version it copied, its dirty flag and a reload; the hook follows the local row. No changes: reloads by itself. Changes: the `ChangedElsewhere` line ("Load it" / "Keep mine"). Deleted elsewhere: "Throw away" / "Keep mine" (saving brings it back). Used by the template and routine editors.
- **Lock order.** `sync_push` and `command_commit` take the user's counter lock (`sync_lock`) before touching any row, so an agent and the phone writing the same record at once wait for each other instead of deadlocking. A user's writes run one after another.
- **No backup timer.** Pulls on foreground, (re)join and the signal. A write's own pull after its push stays throttled to once a minute, but the push's own signal comes back to the same phone and pulls once more (it carries no device id).

## Why
- The delay was two things: the phone pulled only when nudged (at most once a minute), and the server hid the last 30 s of changes. A signal fixes the first; change numbers fix the second without a hold-back.
- Broadcast from the database (not Postgres Changes) costs one message per write, needs no table replication and scales to many users (Supabase limits: Free 200 connections, 2M messages a month; Pro 500 connections included).

## Consequences
- Prod: Realtime "Allow public access" must be off for private channels (Realtime settings in the dashboard).
- supabase-js already includes Realtime: no new dependency, no native rebuild.
- Deploy overlap: the old `sync_pull(timestamptz, …)` stays for the API still running while the database deploys first; drop it in a later migration.
- Echo of the phone's own push: `applyOwnRecords` skips a record at an equal `updatedAt`, so editors see no change.
