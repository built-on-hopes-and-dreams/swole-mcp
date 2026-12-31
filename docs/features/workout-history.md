# Workout history

**Status:** in progress
**Owner area:** mobile

## What
Every finished workout: list (Home's calendar, by day (ADR 0041), the Progress tab's latest three, a template's "Done from this template") and a detail page with every set, the headline stat, muscles, and a link to the template it came from.

## Where
- mobile: `features/workout/WorkoutList.tsx`, `history.ts` (`useWorkoutCount`), `format.ts` (`headlineOf`, `supportingStats`).
- Home: `features/calendar` (`TrainingCalendar`, `month.ts`, `hooks.ts`): workouts by day.
- `workout/history/[id]?at=<exercise of it>` opens at that exercise: `PlanCards reveal={{ ids, first: true }}` goes to its card once every card has its height.
- routes: `progress/workouts` (50 at a time; See all in the Progress tab, ADR 0093), `workout/history/[id]`, recap links to it.
- Recap (ADR 0040): the scoreboard's frame (`ScorePanel`, `ExerciseRail` with `finished`), the headline's change against the last workout of the same template, medals, and an exercise breakdown (`features/workout/recap.ts`, `RecapParts.tsx`). What to do with the plan (`TemplateOffer`) comes last.

## Decisions
- Detail reuses `PlanCards` in view mode; PRs will show in the card's `mark` slot from `workout.records` (ADR 0023).
- Headline stat follows what was done (volume, distance, time, reps, sets).
- A workout whose template is gone can be saved as a new template from its page.

## Gotchas
- Unfinished sets are not in the saved workout; history shows only what was done.
