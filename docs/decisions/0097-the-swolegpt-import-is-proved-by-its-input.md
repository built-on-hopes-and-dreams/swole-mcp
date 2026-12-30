# 0097 — The SwoleGPT import is proved by its input, not by looking at accounts

**Date:** 2026-12-30 · **Status:** accepted

## Context
People move from SwoleGPT with everything they logged. The first plan checked every real account before launch and stopped on values Swole can't hold. "Why should you check every account. You are supposed to design a workflow so that it's deterministic and you can be 100% confident" (the user). A stop would also leave a person stuck: SwoleGPT can't edit a workout.

## Decision
- **The input is every record SwoleGPT could save.** It checked each one against a schema before saving, in all 36 commits of its history. `input.ts` is the union of those schemas, strict, with an outcome for each field; a field without one does not compile. `COLLECTIONS` says the same for each kind of record.
- **Every value in it has one outcome.** It moves, it moves by a rule of `RULES`, or it stays behind. A number Swole has no column for, or that is outside its limits, goes in the set's note as it was. What a rule changed and what stayed behind is in `changes`, with the old value whole. The app's own bookkeeping (`left` in `OUTCOMES`) is not listed.
- **`convert` is a pure function.** The account and what Swole knows go in, whole items and the list of changes come out.
- **An import only adds.** New ids are derived from the old ones, and what an earlier import made (`already`) is neither made nor changed again, whatever happened to it since in either app. New things link to it.
- **An exercise means what it is now** (0021): a workout's numbers move as they are, and its share of body weight and its muscles are the exercise's. Where the workout was saved with others, that is listed.
- **Only a record no version could have written stops an import**, with its place and what is wrong, before anything is written.
- **The export is kept with the import**, so whatever changed or stayed behind can still be read.

## The proof
- Made-up accounts are drawn from the input's own schemas, at the edges of both apps' limits. Each has to convert, pass Swole's schemas and every CHECK of its tables, and `accountedFor` compares the two accounts value by value, without the converter's rules. Every rule has to come up.
- A second import makes nothing; a later one with records added, changed and deleted only adds.
- The same accounts are saved in the real database schema and read back.
- `every-version.ts` does it with records drawn from the schemas of each commit of a SwoleGPT clone, and checks that every collection has an outcome.

## What code can't prove
Records changed by hand in SwoleGPT's database, or saved before its first commit (August 30, 2026). If one doesn't fit, that person's import stops with nothing written, and their SwoleGPT data is untouched.
