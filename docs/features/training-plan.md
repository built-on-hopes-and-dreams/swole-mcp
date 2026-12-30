# Progression rules, supersets, timers and what counts

**Status:** done (branch claude/relational-schema)
**Owner area:** shared + mobile + db

## What
- **Progression rule** per exercise: its targets come from what was done last time, in every workout and template (ADR 0069).
- **Superset**: two to six exercises done together on one card, lettered and coloured, sets in any order (ADR 0070).
- **Timers that speak**: stopwatches and countdowns with checkpoints; they time a set and write it down (ADR 0071).
- **What counts**: which set types are in every total, and work per side of the body (ADR 0068).

## Where
- shared: `progression.ts` (`targetsFor`, `pastSessions`, `progressed`, `suggestedProgression`), `supersets.ts` (`blocksOf` and every edit of one), `timers.ts` (`cuesOf`), `set-types.ts` (`countedSetTypes`, `setCount`), `muscles/sides.ts`. Commands: `set_exercise_preference` (rule, timer), `set/split_workout_superset`, `set/split_template_superset`, `move_template_set`, `create/update/delete/list_timers`, `update_profile` `setCounts` (app only).
- db: `20261224040000_training_plan_features.sql`: `exercise_progressions` + `_sets`, `timer_presets` + `timer_checkpoints`, `exercise_timers`, `set_type_counts`, and columns on workout and template exercises and sets.
- mobile: `features/exercises/progression.ts` (the form, the kinds' names, the preview), `features/workout/` (`SupersetCard`, `SupersetSheets`, `MemberBadge`, `timerRun` (what a run plays, pure), `timer`, `setTiming` (logs a timed set), `TimerSheets`, `TimeSetAction`), `ui/reorder/SortableRows`, `ui/DurationField`, `modules/workout-alert` (`Voice.kt`).
- routes: `/exercise/progression?id=`, `/workout/timers`, `/workout/timer-edit?id=`, `/profile/training`.

## Decisions
- ADRs 0068 to 0071.
- Anything that adds sets up takes `counted`; never compare a set type with `'warmup'`.
- Read exercises that may be in a superset through `blocksOf`, and change one through `supersets.ts`: positions and rests are kept there.

## Gotchas
- No timer is ready-made (ADR 0098): a list with none says so and offers a new one.
- The phone builds a started workout itself: `optimisticStart` must give `startedWorkout` the same reads as the command (`active.test.ts`).
- A run's sounds are handed over whole. Change the run (the store), never the schedule: ±, resume and a new target each send a new one.
- A set countdown is written down one second after zero, so its rest doesn't cut the long tone short.
- Values are SI: a rule that climbs calories holds joules.
- The voice can't be heard on the CI emulator; `adb logcat -s WorkoutAlert` says that a line was given to the voice, and how late, never its words.
