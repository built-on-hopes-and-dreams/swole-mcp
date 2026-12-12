# Exercise catalog

**Status:** data imported, not yet in DB or UI
**Owner area:** db + shared

## What
868 exercises with muscle shares that drive the 3D body heat map, filtering and suggestions.

## Where
- Data: `data/exercises/` (see its README for files, sources, licenses).
- Muscle slugs: `packages/shared/src/muscles/`.
- Legacy logic to port (search, filters, suggest-next, load fraction): `docs/legacy/swole-gpt-exercise-catalog/`.
- Validation test: `apps/api/src/seed/exercises.test.ts`.

## Next
- Supabase migration for `exercises` (+ `exercise_muscles`) and an idempotent `db:seed` loader from `exercises.json`, run by the deploy pipeline.
- Mirror images to Supabase Storage.

## Gotchas
- Muscle `share`s per exercise sum to 1; slugs must be taxonomy leaves.
