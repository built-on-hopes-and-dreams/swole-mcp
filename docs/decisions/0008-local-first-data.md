# 0008 — Local-first user data: SQLite is the truth, an outbox syncs it

**Date:** 2026-12-13 · **Status:** accepted · Outbox of whole documents and last-write-wins superseded by 0047 and 0049; the catalogue-through-UserScope rule departed from by 0051

## Decision
- **Things the user creates** (workouts, then templates, routines, body logs) live in a per-user SQLite file on the device (`user-<id>.data.db`, opened only through `UserScope`). The UI reads and writes it directly. The network is never on the path of a tap.
- **Ids are made on the device** (UUID v4), so a record has the same id before and after sync and a retried upload can't create a duplicate.
- **One write = one transaction**: the row changes and an `outbox` row is added together. Nothing reaches the server except through the outbox.
- **Sync engine** (`apps/mobile/src/data/sync.ts`): one loop at a time; it runs after a write, on app foreground and when the network comes back. It sends outbox rows oldest-first to the API (`POST /sync/push`, idempotent upsert by id, last-write-wins on `updatedAt`) and deletes a row only once the server acks it. Failures back off; nothing is dropped. Pull (`GET /sync/pull?cursor=`) comes with multi-device.
- **Entities are registered, not special-cased**: a new kind of record adds a table and a registry entry (schema + table), and gets storage, outbox and sync for free.
- **The active workout is a draft**: one row in `active_workout`, rewritten on every change (debounced) and flushed when the app goes to the background. It never syncs. Finishing it is one transaction: insert the workout, add an outbox row, delete the draft.
- Server data that the user doesn't own (catalog, themes) stays on TanStack Query + the persisted cache.

## Why not a sync product
- PowerSync (SQLite ↔ Postgres, has a Supabase integration) is the closest fit. It adds a separately hosted service, and its writes would still go through our API (auth, validation, the future MCP server). Our data is single-owner and mostly append-only, so last-write-wins by id is enough today. Reads go through repository functions, so it can replace the transport later without touching screens.
- TanStack Query offline mutations: the cache is not a database, and our persister drops it when the contract version changes, which would lose unsynced workouts.
- WatermelonDB / RxDB / Legend-State: each brings its own schema/reactivity layer for a problem two tables solve.

## Consequences
- Every local table needs RLS-equivalent scoping, which it gets from the per-user file.
- Server tables must accept client ids and `updatedAt`, and treat push as idempotent.
