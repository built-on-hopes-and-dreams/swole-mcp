# Performance records (PRs, medals, charts)

**Status:** in progress
**Owner area:** shared, mobile

## What
Every completed set is measured on the numbers its exercise's columns allow (e1RM, heaviest, volume, reps at a weight, distance, pace, …) and ranked against the lifter's log. A top-3 result earns a gold, silver or bronze medal: live as sets are ticked (with a notice), kept when the workout finishes. The exercise page charts each metric with tappable sessions, current, best and top 3; a running workout shows as a last dotted point until it's finished.

## Where
- shared: `packages/shared/src/performance.ts` (metrics, `Board`, `rankWorkout`, `exerciseSeries`), `workout.ts` (`workout.records`), `exercise-stats.ts` (medal counts)
- mobile: `apps/mobile/src/features/performance/` (`records.ts` ranks against the db, `live.ts` live store, `useRecordNotices.tsx`, `SetPerformance.tsx`, `RecordList.tsx`, `PerformanceStats.tsx`, `present.ts` words and values)
- ui kit: `ui/Medal.tsx`, `ui/LineChart.tsx`, `ui/notice/` (generic notices), `StatStrip` and `NavRow` take a lead / accessory mark
- shown in: active workout (PRs count, row medals, set detail), recap, workout page, workout lists (home, library, template), exercise list (medal last time), exercise Stats tab

## Decisions
- Formulas and medal rules: ADR 0024. Metrics come from columns, never names.
- Live medals are derived, never stored: untick or reset clears them and their notice. `finish` stores them in `workout.records` as events with their rank.
- A medal needs a new distinct value in the top 3 that beats at least one earlier value. Ties and an exercise's first session earn none.
- The workout page shows the stored medals; the set detail is ranked against the log now.
- An exercise with a PR shows the best medal beside its name on every card, open or closed, with the count from two on; a tap lists them (`ExercisePrs`, `exercisePrs`): running and finished workouts, supersets and an exercise's history count the same way, so they add up to the workout's PRs. A session total reads "All sets together".
- A PR is a set (or a session total), not a metric: one set that tops e1RM and heaviest is one PR with two medals (`recordAchievements`). Counts and lists group this way.
- `finish_workout` ranks the same way the live store does (`rankWorkout` against the workouts that started before, by start then id), with the same body weights: the workout's own is the latest weigh-in at or before its start, earlier workouts without one take the latest (`latestQuery('weight')`, one rule; the live store reads `body_measurements` itself), so the stored medals are the ones the lifter saw.
- Notices are generic (`notices.show({key, group, …})`); records use group `records`, so a newer one replaces the last.

## Gotchas
- Sheets render at the app root (outside UserScope): pass ranks and units in as props.
- `liveRecords.update` ignores sync pulls and weigh-ins for news: only the lifter's own change to done sets notifies.
- The active screen keeps showing the finished workout until the recap opens, so the "No workout running" screen never flashes in between.
- The chart's live point (`liveSeries.ts`) redraws only when that exercise's done sets change (`liveSignature`), never on ticks elsewhere.
- Set rows read their medal from the live store by id (`useStore(..., s => s.bySet[id])`), so a medal redraws only its row.
