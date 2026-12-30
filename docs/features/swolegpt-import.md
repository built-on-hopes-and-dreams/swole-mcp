# Import from SwoleGPT

**Status:** in progress (the conversion and its proof; nothing reads SwoleGPT or saves yet)
**Owner area:** api

## What
A person brings their SwoleGPT workouts, templates, routines, own exercises, food log, own meals and weigh-ins into Swole, and sees beforehand what will change or stay behind.

## Where
- api: `apps/api/src/swolegpt/`: `input.ts` (every record that moves, and each field's outcome), `common.ts` (`RULES`, ids, text, times), `exercises.ts`, `training.ts`, `food.ts`, `convert.ts` (the whole).
- tests: `sample.ts` draws accounts from the schemas, `proof.ts` checks a conversion; `convert.test.ts`, `convert-sql.test.ts` (real database), `every-version.ts` (by hand, against a clone of SwoleGPT).

## Decisions
- ADR 0097: proved by its input. A new rule goes in `RULES`, and the test fails until a made-up account meets it.
- Progression rules are only offered: the two apps work out the next target differently.
- Records and medals are left empty; the save works them out, oldest workout first.

## Gotchas
- A template exercise carries no columns, so its numbers go by the name of the column (`LISTED_COLUMNS`); on the person's own exercise by that exercise's columns.
- `upper-back` meant more muscles in SwoleGPT than Swole's group of that name; `OLD_REGIONS` splits the old one.
- The meals of October 3 have no numbers beside their ingredients.
- Plans over 40 exercises or 50 sets of one move whole. The app edits them; an agent can't send such a plan back in one call.
- The save has to pass `already` (every id earlier imports made), or a changed account would be linked anew.
