# 0062 — The database decides what is stored, and an agent reads it back

**Date:** 2026-12-23 · **Status:** accepted · Replaces the read-back guarantee of ADR 0026 (§2, point 5) and of build spec §7.4

## Context
Every save was read back and compared with what was sent; any difference rolled it all back with an `integrity` error. Supabase runs Postgres with `extra_float_digits = 0`, which writes a `double precision` with 15 digits, so a height of 165 cm (1.6500000000000001 m) came back as 1.65. The server refused it, the phone had already opened the app on its own copy, and the user was sent back to onboarding without a word (Dec 23, app build 9). About a third of weights in pounds would have failed the same way.

The comparison also put the decision in the wrong place. An agent that logs a workout was told only "it differs", never what was stored, and a successful answer was the handler's own copy, not the database's.

## Decision
1. **Nothing compares stored with sent.** The database's types, checks, keys and triggers decide what is stored, and refuse with a reason. All-or-nothing commits, version checks, idempotency and `not_found` for a missing row stay. The `integrity` error code is gone.
2. **An agent's write answers with what is stored**, read after the write in the same transaction, under the agent's own rights. A command that answers with a document reads that document again (`CommandDef.stored`); every other write gets `saved`: each document it changed, whole, with its version (null document when deleted), from the change log's own list of what changed. The runner adds it, so a new command can't forget it. `saved` holds 50 documents, and `savedMore` counts the rest. The agent decides whether that is what it meant.
3. **The app's saves are not compared.** The phone shows its own copy until the server's rows arrive with the next pull, then shows those.
4. **Numbers keep every digit.** `sync.begin` sets `extra_float_digits = 1` for its transaction. Without the comparison nothing would be refused, but 15 digits would still leak: the phone's value would change by its last digit after each sync, undo would write the shortened value back as a change, an unchanged number would raise a "your change replaced…" notice, and a very small edit would count as none.
5. **Tests run with Supabase's settings** (`db/pg-harness.ts`), so a difference between it and plain Postgres shows up there.

## What is lost
If a bug or a trigger in Swole ever changes a value while saving it from the app, the save no longer fails. The app then shows the stored value after the next sync, and says nothing. The tests that compare a phone's rows with the server's (`engine-sql.test.ts`) are what guards against that.

## Why not
- **A tolerant comparison** (ignore the last digits): the server would still judge the agent's work, and the agent would still not see what is stored.
- **`extra_float_digits` on the connection:** Supabase's pooler shares connections between clients, so only a transaction-local setting is certain.
