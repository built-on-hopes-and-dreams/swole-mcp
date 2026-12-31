# Routines

**Status:** in progress
**Owner area:** mobile + shared + db

## What
Library → Routines: plan templates on weekdays or as a rotation over a date range, choose what happens to a missed workout, get a reminder on workout days. Home offers today's routine workout as the main button. A routine's page shows its days on a calendar (done, planned, missed) and lets you look at the next workout and start it, end, delete or restore the routine.

## Where
- shared: `packages/shared/src/calendar.ts` (day keys in a zone), `routines.ts` (schema, `resolveRoutine`, `replanRoutine`, `routineOverview`, `routineProgress`, `nextWorkouts`, `planRoutineReminders`).
- db: `routines`, `routine_weekly_days`, `routine_rotation_days`, `routine_rotation_steps`, `routine_history` (baseline, ADR 0047); on the phone, the mirror. Commands: `packages/shared/src/commands/routines.ts`; the editor's Save: `commands/edits.ts` (`routineEdits`).
- mobile: `src/features/routines/` (`routines.ts` store, `form.ts` editor form, `hooks.ts`, `format.ts`, `ProgressCard.tsx`, `RoutineCalendar.tsx`, `WeekPlan.tsx`, `PlannedRow.tsx`).
- routes: `library/routines`, `routine/[id]`, `routine/edit`; Home card in `(tabs)/index.tsx`.

## Decisions
- ADR 0025. Occurrences are numbered; done-ness is derived from finished workouts (`workout.scheduled`).
- Editing what decides placement keeps the past in `history` and replans from today; the running workout is re-pointed.
- `WeekPlan` is the week, always seven days (`ui/WeekDays`), and under it only the templates that have a day. A tap on a day opens the user's templates in a sheet (`features/templates/TemplateSheet`), with search from nine on, where more days can be lit before one is picked for all of them; Rest day empties them. Templates in turn are added from the same sheet (ADR 0101).
- `usePlannedDays`: every routine's days that aren't done, for Home's calendar.
- A new routine starts today and lasts 8 weeks, with the skip rule and no reminder.

## Gotchas
- Days are computed in the routine's own time zone; Home's "Today" label uses the device's.
- `carry-extend` needs an end date; switching to open-ended turns it into `carry`.
- A deleted template stays in the plan, shown as "Deleted template", with Start off and no reminder.
- Store code stays RN-free so node tests can run it (`routines.test.ts`).
