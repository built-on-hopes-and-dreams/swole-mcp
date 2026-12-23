# 0049 — Change-log sync with a shadow overlay on the phone

**Date:** 2026-12-19 · **Status:** accepted (branch claude/relational-schema; built in stages) · **Amends:** 0030 (change numbers, the owner lock and the live signal are kept) · **Supersedes:** 0008's outbox of whole documents

## Decision
- **The change log is the pull stream, the audit and the undo source.** `sync.change_sets` (one per command run, committed or rejected) and `sync.change_rows` (every row written, with before and after images and its read class). `seq` is stamped by a BEFORE trigger and the row is logged by an AFTER trigger, so a row skipped by `ON CONFLICT` logs nothing. Child writes bump the root's `version` once per transaction (`system_only`).
- **Push:** each local database is a sync client with increasing mutation ids; the server applies them in order (a gap answers 409), one transaction each, and records a refused command once under the client-row lock ("Couldn't sync").
- **Pull:** the last image per key in seq order; pages end on a transaction boundary; `lastMutationId` only on the last page. A cursor below `min_seq` gets a snapshot, many tables to a request (amended Dec 23: one request per table took minutes on a phone).
- **Phone:** the mirror tables are generated (`mirror.gen.ts`). For every key a pending command touched, the phone keeps the server's row in `_shadow` and rebuilds the display row from shadow plus pending writes; a refused or differently resolved command flips to the server's truth at acknowledgement. No handler runs in the pull path.
- **Conflicts at column level:** last arrival wins and an `overwrote` notice offers undo; agents keep `stale`.
- **Retention:** app change sets are kept 90 days (`keep_until`), agent and system change sets are kept (owner question O1). Nothing drops partitions.
- **Live signal (0030, kept):** one Broadcast per transaction on `user:<id>`, payload `{seq, clientId}`.

## Why
Delete-then-reinsert inside one page converges; a page is a real state; a refused optimistic insert leaves no ghost row.

## Consequences
- `apps/mobile/src/data/outbox.ts`, `pull.ts`, `sync.ts` and `agentEdits.ts` are replaced by the engine; live marks read `by` and `cols` from the pull.
- The change log roughly doubles write volume; app images expire at 90 days.
