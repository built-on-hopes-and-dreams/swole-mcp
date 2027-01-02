# Exercise library (search, picker, own exercises, stats)

**Status:** in progress (ADRs 0027, 0118)
**Owner area:** mobile + shared + db

## What
Pick from the full catalogue while training, search by name, short form, slip or whole sentence ("upper chest but not a press"), narrow what was found by its gear and muscles, filter by muscle, equipment, type and movement pattern, favourite exercises, create your own, and see per-exercise totals and a trend in Library > Exercises and the info drawer.

## Where
- shared: `exercises.ts` (schemas, `EQUIPMENT`, `CATEGORIES`, `MOVEMENT_PATTERNS` with phrases, `CUSTOM_METRICS` + `columnsFromPick`, `muscleGroupShares`, `mainMuscleGroup`), `exercise-stats.ts` (`summarizeExercise`, `summaryInputKey`), `sync.ts`.
- db: `supabase/migrations/20261214072621_exercise_library.sql`, `supabase/seeds/exercises-v<N>.sql` (generated: `npm run catalog:build`).
- api: `apps/api/src/library/` (`GET /exercises?since=`, `POST /sync/push`, `GET /sync/pull?cursor=`).
- mobile data: the catalogue in `catalog.db` (`data/catalog.ts`), own exercises and preferences in the mirror, the stats cache (`exercise_stats`, `stats_dirty`, triggers in `data/schema.ts`); `features/exercises/library.ts` (reads and the `create/update/delete_exercise`, `set_exercise_preference` commands; Save sends `exerciseEdits`), `stats.ts`, `meaning.ts` (shipped vectors from `cat.exercise_search_vectors`).
- mobile feature: `features/exercises/` (`library.ts` store, `catalog.ts` hooks, `stats.ts`, `search.ts`, `present.ts`, `ExerciseList.tsx`; names, traits and the rank's numbers: `catalog-searches.json`; the network that reads a search: `search-reader.json`; the assistant's form fill: `meaning.ts` + `MeaningSearch.tsx`, `assistant.ts` + `AssistantSearch.ts`, `embedder.ts`, `useAssistant.ts`), `features/models/` (Wi-Fi model downloads through react-native-executorch in `native.ts`, `keepLoaded.ts` keeps a ready model loaded and frees it on Remove, `timing.ts` times loads and runs for the Profile > Assistant line). Android 8.0+ and 64-bit only (`plugins/withOnDeviceModels.js`).
- shared: `search-vectors.ts` (search text, vector pack, probes), `assistant.ts` (answer schemas, prompts). Search: `text-match.ts` (how alike two texts are), `search-reader.ts` (what was meant), `search-rank.ts`. Scripts: `scripts/catalog/searches.ts` (`npm run catalog:searches`), `scripts/search/train.py`, `scripts/search/fit.ts` (`npm run search:fit`), data in `data/search/`, `scripts/catalog/vectors.ts`, `embed.py` (`npm run catalog:vectors`).
- photos: `features/exercises/images.ts` (bucket URL), `scripts/catalog/images.ts` (`npm run catalog:images`).
- routes: `workout/add` (picker), `exercise/[id]` (info), `exercise/edit` (create/edit own), `library/exercises`, Library tab.
- Library tab (ADR 0040): `features/library` `Shelf` rows for Exercises, Templates and Routines (cards, See all, a New card at the end); `picks.ts` chooses the 12 exercise cards (last trained or changed first, then favourites, then the rest). The info screen's muscles are `MuscleSummary` with the exercise's shares.
- kit: `ui/SearchField`, `ui/FilterChip` (+ `ToggleChip`), `ui/SuggestionChip`, `ui/ChipSelect` (+ `ChipChoice`), `ui/Sparkline`, `ui/overlayInset`; glyphs `search`, `star`, `star.filled`.

## Decisions
- See ADRs 0021, 0022, 0027 (smart search) and 0028 (photos in Storage, shipped vectors, per-exercise settings, replacement links). Own exercises are private, stored as full docs so friends can fork them later.
- The picker and the library page share `ExerciseList`; its rows stand in named groups like every list in the app (`GroupSlice` + `NavRow`, one row at a time for `PageList`), and what was found is counted in its group's name; just what was typed comes first, then what was meant, and only what answers nearly as well as the best is listed (ADR 0118); chips under the filters narrow it by gear and muscles some of it has (tap to make it a filter). The list fades while it catches up with the typing. New exercise takes the search as its name only when nothing matched.
- A search that names nothing goes by what it means, without a connection or a download; what you do or made comes first in it.
- Creating an exercise whose name reads like one in the library ("Push sled", "Pull ups") shows it with a way to use that one instead (`sameNamed`).
- Empty search: adding → Suggested for this workout, Favourites, Recent, then A–Z; replacing → Similar, then A–Z. Adding lowers muscles the workout already trains and lifts complementary ones.
- A custom exercise is created from a short form: name, whether it lifts your body weight, what you log (any mix of columns, ADR 0022), sides, the muscles or whole groups it works with the percentage of the effort each takes (`features/exercises/effort.ts`, ADR 0083), category (follows what you log until you or the assistant set it), equipment, movement, how-to. Assistance with no body weight lifted is refused on save, never dropped. With the assistant on, the form fills in from the name as the model writes (equipment, category, movement, logs, then muscles copied from the nearest catalogue exercise), never over a field you set; one Undo puts back what it changed (`useFormFill`, render-tested). Saving embeds the exercise at once, for later form fills (`useEmbedOnSave`). From the picker it goes straight into the workout.
- "New exercise" is a button in the header, of the picker and of the page; when nothing matches, a `Create "<query>"` row stands in the list's place. Filters sit on one line and applied or suggested tags on one more, each scrolling sideways (`ui/ChipRow`, ADR 0039).
- Per exercise you can set a unit per column, a rest after each set and a pinned note (About > Your settings). Adding or swapping the exercise into a workout or template copies the units and rest in (a swapped set keeps a rest it already had); the pinned note shows on its card. An exercise an agent adds gets the same units and rest unless the agent sends its own. A saved unit must be one its column offers; anything else is refused when saved and is a parse error when read (ADR 0031). Removing a column from your own exercise removes its saved unit. A rest is 60 minutes at most, the same for a set's own rest, a saved rest and the dials (`REST_MAX_SEC`).
- The line under a name shows the first equipment and the group of the single biggest muscle (the drawer's top bar), so Pullups reads Lats, not Biceps.

## Gotchas
- A new catalogue version = edit `data/exercises/exercises.json` (retired ids: `replacements.json`), `npm run catalog:build`, commit all three generated files, then `npm run catalog:vectors` (needs Hugging Face) so the vectors seed matches. Never edit an applied seed file.
- `npm run dev` applies new migrations and seeds to the local database (`npm run db:migrate`), keeping local data.
- Stats are refreshed when read (`readExerciseStats`), never inside a write.
- Lists and `Screen` pad their bottom by `useOverlayInset()` so the In progress bar never covers the last rows; the main layout provides it from `useWorkoutBarSpace`.
- The drawer photo appears only after it has downloaded (`Image.prefetch`), below the text, so there is no empty grey box offline.
