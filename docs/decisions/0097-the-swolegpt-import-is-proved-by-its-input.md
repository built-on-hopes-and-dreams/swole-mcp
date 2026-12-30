# 0097 — The SwoleGPT import is proved by its input, not by looking at accounts

**Date:** 2026-12-30 · **Status:** accepted

## Context
People move from SwoleGPT with everything they logged. The first plan checked every real account before launch and stopped on values Swole can't hold. "Why should you check every account. You are supposed to design a workflow so that it's deterministic and you can be 100% confident" (the user). A stop would also leave a person stuck: SwoleGPT can't edit a workout.

## Decision
- **The input is everything SwoleGPT could save.** It checked each record against a schema before every save, in all 36 commits of its history. `input.ts` is the union of those schemas, strict, with an outcome for each field; a field without one does not compile.
- **Every value in it has one outcome** (`RULES` in `common.ts`): it moves, it moves by a stated rule, or it stays behind and is listed. A number Swole has no column for, or that is outside its limits, goes in the set's note as it was. Nothing is guessed, and nothing changes unlisted.
- **`convert` is a pure function.** The account and what Swole knows go in, whole items and the list of changes come out. New ids are derived from the old ones, so a second import finds what the first made.
- **Only a record no version could have written stops an import**, with its place and what is wrong, before anything is written.
- **The export is kept with the import**, so whatever changed or stayed behind can still be read.

## The proof
- Made-up accounts are drawn from the input's own schemas, at the edges of both apps' limits. Each has to convert, pass Swole's schemas and every CHECK of its tables, and account for each number, text and record without using the converter's own rules. Every rule has to come up.
- The same, saved in the real database schema and read back.
- `every-version.ts` draws records from the schemas of each commit of a SwoleGPT clone.

## What code can't prove
Records changed by hand in SwoleGPT's database, or saved before its first commit (August 30, 2026). If one doesn't fit, that person's import stops with nothing written, and their SwoleGPT data is untouched.
