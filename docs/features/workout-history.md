# Workout history

**Status:** in progress
**Owner area:** mobile

## What
Every finished workout: list (Home "Recent", Library → Workouts, a template's "Done from this template") and a detail page with every set, the headline stat, muscles, and a link to the template it came from.

## Where
- mobile: `features/workout/WorkoutList.tsx`, `history.ts` (`useWorkoutCount`), `format.ts` (`headlineOf`, `supportingStats`).
- routes: `library/workouts` (50 at a time), `workout/history/[id]`, recap links to it.

## Decisions
- Detail reuses `PlanCards` in view mode; PRs will show in the card's `mark` slot from `workout.records` (ADR 0023).
- Headline stat follows what was done (volume, distance, time, reps, sets).
- A workout whose template is gone can be saved as a new template from its page.

## Gotchas
- Unfinished sets are not in the saved workout; history shows only what was done.
