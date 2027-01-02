# Import from SwoleGPT

**Status:** built, open to whoever the server's `SWOLEGPT_ALLOWED` names (ADR 0117)
**Owner area:** api, app

## What
A person brings their SwoleGPT workouts, templates, routines, own exercises, food log, own meals and weigh-ins into Swole, and sees beforehand what will change or stay behind.

## Where
- api: `apps/api/src/swolegpt/`: `input.ts` (every record that moves, and each field's outcome), `common.ts` (`RULES`, ids, text, times), `exercises.ts`, `training.ts`, `food.ts`, `convert.ts` (the whole).
  `source.ts` signs in to SwoleGPT and reads the export; `import.ts` is the import itself (look, save, undo); `routes.ts` its doors; `allowed.ts` who may use them; `words.ts` says each change; `zones.ts` the time zones to pick from.
- shared: `swolegpt.ts`: everything the app and the API say to each other.
- app: `app/(app)/(main)/profile/swolegpt/` (the page is whatever the import is at; `zone`, `changes`), `features/swolegpt/` (`access.tsx`: the tile on Profile and the page, only when the server says so).
- database: `swolegpt_links`, `swolegpt_imports`, `swolegpt_records`: the server's own, never on a phone.
- tests: `allowed.test.ts`, `allowed-sql.test.ts` (who may, and accounts as the live SwoleGPT exports them), `access.render.test.tsx`; `import-sql.test.ts` (through the API's doors, against `stand-in.ts`), `import.render.test.tsx` (the screens), `sample.ts` draws accounts from the schemas, `proof.ts` checks a conversion; `convert.test.ts`, `convert-sql.test.ts` (real database), `every-version.ts` (by hand, against a clone of SwoleGPT).

## Decisions
- ADR 0097: proved by its input. A new rule goes in `RULES`, and the test fails until a made-up account meets it.
- Progression rules are only offered: the two apps work out the next target differently.
- The first page says who will see the workouts that come over: they follow the person's own Workouts setting.
- What is in Swole stays as it is. Workouts at the same time and days with food in both apps are asked about; a day weighed in both keeps Swole's weigh-in, and a workout without a body weight takes the last weigh-in before it from either.
- Records and medals are left empty; the save works them out, oldest workout first.
- ADR 0122: what it takes to be open to everyone.
- ADR 0100: signing in, looking, saving and undoing whole.

## Opening it
First SwoleGPT releases its sign-in page and `GET /v1/export`. Then, with no release of Swole and nothing to open in Render: run the `swolegpt import` workflow on `main` with who may (usernames with commas between, `everyone` or `nobody`) and, the first time, SwoleGPT's address. The list typed replaces the one before. A username nobody has changes nothing.

It sets `SWOLEGPT_URL` (stays set from then on: an undo needs it) and `SWOLEGPT_ALLOWED` (account ids, `*`, or not there for nobody), and restarts the API. The server doesn't start with anything else in them. The app shows the tile the next time Profile is opened online. Opening it to everyone deserves a line in whatsNew.json.

To see it before that: `node --conditions=@swole/source --import tsx apps/api/src/swolegpt/stand-in.ts <port>` answers as SwoleGPT with a made-up account; start the API with `SWOLEGPT_URL` set to it and `SWOLEGPT_ALLOWED=*`.

## Gotchas
- Each child row written or deleted has `sync.bump_root` look its root up. While the statistics don't know the new workouts, Postgres reads all of the person's workouts for each (`workouts_day` instead of the primary key), so a save and an undo take about twice as long. `flush` sends at most 1,000 rows a statement (`db/writer.ts`), which keeps each far from the database's 15 s.
- Off the list with something brought over: the page shows it and its undo, nothing else. An undo refuses once something in it was changed, as for anyone.
- The lock is read in its own transaction before the view: read inside it, a save that ends meanwhile would show as unsaved.
- A template exercise carries no columns, so its numbers go by the name of the column (`LISTED_COLUMNS`); on the person's own exercise by that exercise's columns.
- `upper-back` meant more muscles in SwoleGPT than Swole's group of that name; `OLD_REGIONS` splits the old one.
- The meals of October 3 have no numbers beside their ingredients.
- Plans over 40 exercises or 50 sets of one move whole. The app edits them; an agent can't send such a plan back in one call.
- The save has to pass `already` (every id earlier imports made), or a changed account would be linked anew.
