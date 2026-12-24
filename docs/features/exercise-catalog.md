# Exercise catalog

**Status:** done (seeded per version, used by the exercise library)
**Owner area:** db + shared

## What
868 exercises with muscle shares that drive the 3D body heat map, filtering and suggestions.

## Where
- Data: `data/exercises/` (see its README for files, sources, licenses).
- Muscle slugs: `packages/shared/src/muscles/`.
- Legacy logic to port (search, filters, suggest-next, load fraction): `docs/legacy/swole-gpt-exercise-catalog/`.
- Validation test: `apps/api/src/seed/exercises.test.ts`.

- Generated from it: `supabase/seeds/exercises-v<N>.sql`, `apps/mobile/src/features/exercises/catalog-snapshot.json`, `data/exercises/catalog-version.json` (`npm run catalog:build`; `npm test` checks they're current).
- Photos: `npm run catalog:images` copies them to the `exercise-images` bucket (dev and deploy run it; a photo its source says is gone only warns, any other miss fails so a re-run finishes it). Retired ids map to their replacement in `data/exercises/replacements.json`. ADR 0028.
- How the app uses it: [exercise library](exercise-library.md), ADR 0021.

## Next
- Run `npm run catalog:vectors` for v4 (needs Hugging Face).

## Gotchas
- Muscle `share`s per exercise sum to 1; slugs must be taxonomy leaves.
- v6 (2026-12-24): Farmer's Walk, Rickshaw Carry and Yoke Walk record weight and time, not weight and reps (ADR 0071). Plans and workouts made before keep their columns.
- v2 (2026-12-14) gave real gear to the rows the source left as "other" (pull-up bar, dip bars, box, plate, rings or straps, strongman gear, …). Only four rows keep "other" (balance board, heavy bag, skating, wrist roller).
