# Exercise library (search, picker, own exercises, stats)

**Status:** in progress (search layer 1 built; layers 2 and 3 in progress, ADR 0027)
**Owner area:** mobile + shared + db

## What
Pick from the full catalogue while training, search with gym words ("db chest", "cable row", "pec deck"), get gym words read as suggested filter chips, filter by muscle, equipment, type and movement pattern, favourite exercises, create your own, and see per-exercise totals and a trend in Library > Exercises and the info drawer.

## Where
- shared: `exercises.ts` (schemas, `EQUIPMENT`, `CATEGORIES`, `MOVEMENT_PATTERNS` with phrases, `CUSTOM_METRICS` + `columnsFromPick`, `muscleGroupShares`, `mainMuscleGroup`), `exercise-stats.ts` (`summarizeExercise`, `summaryInputKey`), `sync.ts`.
- db: `supabase/migrations/20261214072621_exercise_library.sql`, `supabase/seeds/exercises-v<N>.sql` (generated: `npm run catalog:build`).
- api: `apps/api/src/library/` (`GET /exercises?since=`, `POST /sync/push`, `GET /sync/pull?cursor=`).
- mobile data: `data/local.ts` (migration 2: catalogue, own exercises, prefs, stats cache + triggers), `data/pull.ts`, `data/sync.ts`.
- mobile feature: `features/exercises/` (`library.ts` store, `catalog.ts` hooks, `stats.ts`, `search.ts`, `present.ts`, `ExerciseList.tsx`; smart search: `meaning.ts` + `MeaningSearch.tsx`, `assistant.ts` + `AssistantSearch.ts`, `embedder.ts`, `useAssistant.ts`), `features/models/` (Wi-Fi model downloads through react-native-executorch in `native.ts`, `keepLoaded.ts` keeps a ready model loaded and frees it on Remove, Profile > Search line). Android 8.0+ and 64-bit only (`plugins/withOnDeviceModels.js`).
- shared: `search-vectors.ts` (search text, vector pack, probes), `assistant.ts` (answer schemas, prompts). Scripts: `scripts/catalog/vectors.ts`, `embed.py` (`npm run catalog:vectors`).
- routes: `workout/add` (picker), `exercise/[id]` (info), `exercise/edit` (create/edit own), `library/exercises`, Library tab.
- kit: `ui/SearchField`, `ui/FilterChip` (+ `ToggleChip`), `ui/SuggestionChip`, `ui/ChipSelect` (+ `ChipChoice`), `ui/Sparkline`, `ui/overlayInset`; glyphs `search`, `star`, `star.filled`.

## Decisions
- See ADRs 0021, 0022 and 0027 (smart search). Own exercises are private, stored as full docs so friends can fork them later.
- The picker and the library page share `ExerciseList`; the line under the search box gives the count; how the query was read shows as suggested chips above it (dashed; tap to make strict, cross to remove). The list fades while it catches up with the typing. New exercise takes the search as its name only when nothing matched.
- Plain words that some names match in full show only those names ("pull ups" finds what "pullups" finds); the last word matches as a prefix from its first letter.
- Creating an exercise whose name reads like one in the library ("Push sled", "Pull ups") shows it with a way to use that one instead (`sameNamed`).
- Empty search: adding → Suggested for this workout, Favourites, Recent, then A–Z; replacing → Similar, then A–Z. Adding lowers muscles the workout already trains and lifts complementary ones.
- A custom exercise is created from a short form: name, whether it lifts your body weight, what you log (any mix of columns, ADR 0022), sides, main/other muscle groups, category (follows what you log until you or the assistant set it), equipment, movement, how-to. Assistance with no body weight lifted is refused on save, never dropped. With the assistant on, the form fills in from the name as the model writes (equipment, category, movement, logs, then muscles copied from the nearest catalogue exercise), never over a field you set; one Undo puts back what it changed (`useFormFill`, render-tested). Saving embeds the exercise for meaning search at once (`useEmbedOnSave`). From the picker it goes straight into the workout.
- "New exercise" sits in the row under the filters, always in view (it reads `Create "<query>"` when nothing matches). Filter chips wrap instead of scrolling sideways.
- The line under a name shows the first equipment and the group of the single biggest muscle (the drawer's top bar), so Pullups reads Lats, not Biceps.

## Gotchas
- A new catalogue version = edit `data/exercises/exercises.json`, `npm run catalog:build`, commit all three generated files. Never edit an applied seed file.
- `npm run dev` applies new migrations and seeds to the local database (`npm run db:migrate`), keeping local data.
- Stats are refreshed when read (`readExerciseStats`), never inside a write.
- Lists and `Screen` pad their bottom by `useOverlayInset()` so the In progress bar never covers the last rows; the main layout provides it from `useWorkoutBarSpace`.
- The drawer photo appears only after it has downloaded (`Image.prefetch`), below the text, so there is no empty grey box offline.
