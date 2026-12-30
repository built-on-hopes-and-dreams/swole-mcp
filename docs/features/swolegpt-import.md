# Import from SwoleGPT

**Status:** built, switched off (`SWOLEGPT_OPEN` in `packages/shared/src/swolegpt.ts`)
**Owner area:** api, app

## What
A person brings their SwoleGPT workouts, templates, routines, own exercises, food log, own meals and weigh-ins into Swole, and sees beforehand what will change or stay behind.

## Where
- api: `apps/api/src/swolegpt/`: `input.ts` (every record that moves, and each field's outcome), `common.ts` (`RULES`, ids, text, times), `exercises.ts`, `training.ts`, `food.ts`, `convert.ts` (the whole).
  `source.ts` signs in to SwoleGPT and reads the export; `import.ts` is the import itself (look, save, undo); `routes.ts` its doors; `words.ts` says each change; `zones.ts` the time zones to pick from.
- shared: `swolegpt.ts`: the switch and everything the app and the API say to each other.
- app: `app/(app)/(main)/profile/swolegpt/` (the page is whatever the import is at; `zone`, `changes`), `features/swolegpt/`.
- database: `swolegpt_links`, `swolegpt_imports`, `swolegpt_records`: the server's own, never on a phone.
- tests: `import-sql.test.ts` (through the API's doors, against `stand-in.ts`), `import.render.test.tsx` (the screens), `sample.ts` draws accounts from the schemas, `proof.ts` checks a conversion; `convert.test.ts`, `convert-sql.test.ts` (real database), `every-version.ts` (by hand, against a clone of SwoleGPT).

## Decisions
- ADR 0097: proved by its input. A new rule goes in `RULES`, and the test fails until a made-up account meets it.
- Progression rules are only offered: the two apps work out the next target differently.
- Records and medals are left empty; the save works them out, oldest workout first.
- ADR 0100: signing in, looking, saving and undoing whole.

## Opening it
1. SwoleGPT releases its sign-in page and `GET /v1/export` (branch `claude/swole-export` there).
2. Here, in one change: `SWOLEGPT_OPEN` to true, `SWOLEGPT_URL` in render.yaml, a line in whatsNew.json.

To see it before that: `node --conditions=@swole/source --import tsx apps/api/src/swolegpt/stand-in.ts <port>` answers as SwoleGPT with a made-up account; start the API with `SWOLEGPT_URL` set to it.

## Gotchas
- The lock is read in its own transaction before the view: read inside it, a save that ends meanwhile would show as unsaved.
- A template exercise carries no columns, so its numbers go by the name of the column (`LISTED_COLUMNS`); on the person's own exercise by that exercise's columns.
- `upper-back` meant more muscles in SwoleGPT than Swole's group of that name; `OLD_REGIONS` splits the old one.
- The meals of October 3 have no numbers beside their ingredients.
- Plans over 40 exercises or 50 sets of one move whole. The app edits them; an agent can't send such a plan back in one call.
- The save has to pass `already` (every id earlier imports made), or a changed account would be linked anew.
