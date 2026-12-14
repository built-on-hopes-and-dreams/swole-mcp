# Exercise library (search, picker, own exercises, stats)

**Status:** in progress (layers 2 and 3 of search come later, ADR 0021)
**Owner area:** mobile + shared + db

## What
Pick from the full catalogue while training, search with gym words ("db chest", "cable row", "pec deck"), filter by muscle, equipment and type, favourite exercises, create your own, and see per-exercise totals and a trend in Library > Exercises and the info drawer.

## Where
- shared: `exercises.ts` (schemas, `EQUIPMENT`, `CATEGORIES`, `MOVEMENT_PATTERNS` with phrases, `CUSTOM_EXERCISE_KINDS`, `muscleGroupShares`), `exercise-stats.ts` (`summarizeExercise`, `summaryInputKey`), `sync.ts`.
- db: `supabase/migrations/20261214072621_exercise_library.sql`, `supabase/seeds/exercises-v<N>.sql` (generated: `npm run catalog:build`).
- api: `apps/api/src/library/` (`GET /exercises?since=`, `POST /sync/push`, `GET /sync/pull?cursor=`).
- mobile data: `data/local.ts` (migration 2: catalogue, own exercises, prefs, stats cache + triggers), `data/pull.ts`, `data/sync.ts`.
- mobile feature: `features/exercises/` (`library.ts` store, `catalog.ts` hooks, `stats.ts`, `search.ts`, `present.ts`, `ExerciseList.tsx`).
- routes: `workout/add` (picker), `exercise/[id]` (info), `exercise/edit` (create/edit own), `library/exercises`, Library tab.
- kit: `ui/SearchField`, `ui/FilterChip` (+ `ToggleChip`), `ui/ChipSelect`, `ui/Sparkline`; glyphs `search`, `star`, `star.filled`.

## Decisions
- See ADR 0021. Own exercises are private, stored as full docs so friends can fork them later.
- The picker and the library page share `ExerciseList`; the line under the search box says how the query was read ("Showing dumbbell · chest exercises").
- Empty search: Recent (last done) then A–Z; when replacing: Similar (same movement, same main muscle) then A–Z.
- A custom exercise is created from a short form: name, what you log (kind → metrics), sides, main/other muscle groups, equipment, how-to. From the picker it goes straight into the workout.

## Gotchas
- A new catalogue version = edit `data/exercises/exercises.json`, `npm run catalog:build`, commit all three generated files. Never edit an applied seed file.
- `npm run dev` applies new migrations and seeds to the local database (`npm run db:migrate`), keeping local data.
- Stats are refreshed when read (`readExerciseStats`), never inside a write.
