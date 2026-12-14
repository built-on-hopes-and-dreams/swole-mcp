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
- How the app uses it: [exercise library](exercise-library.md), ADR 0021.

## Next
- Mirror images to Supabase Storage.

## Gotchas
- Muscle `share`s per exercise sum to 1; slugs must be taxonomy leaves.
- v2 (2026-12-14) gave real gear to the rows the source left as "other" (pull-up bar, dip bars, box, plate, rings or straps, strongman gear, …). Only four rows keep "other" (balance board, heavy bag, skating, wrist roller).
