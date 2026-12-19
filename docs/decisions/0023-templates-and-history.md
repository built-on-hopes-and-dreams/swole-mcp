# 0023 — Templates are synced plans; workouts remember theirs

**Date:** 2026-12-14 · **Status:** accepted · Replaces the dummy templates of the workout feature (no earlier ADR) · Document shapes and plan-id reuse superseded by 0047

## Decision
- **A template is a synced entity** (`templateSchema` in `packages/shared/src/templates.ts`, table `workout_templates` with RLS, outbox entity `template`, local table `templates`). It holds a name, a note and planned exercises whose sets have no `doneAt`. Deleting writes a tombstone, so Restore and sync work like workouts (ADR 0008).
- **Ids carry the link.** A workout started from a template copies its exercise and set ids (`workoutFromTemplate`, which also re-reads each exercise's current library columns). After the workout, `templateChanges(plan, template)` diffs by id: added, removed, swapped, reordered, set count, values (per metric, with the display unit), rest, set type, note. Nothing else is stored to make the diff work.
- **The plan, not the record, is compared.** The saved workout drops unfinished sets; the in-memory `lastPlan` keeps every planned set, so skipping a set is never read as "remove it from the template".
- **The workout remembers its template**: `templateId` plus `templateUpdatedAt` (the template's `updatedAt` at start). If the template changed since, the recap says so before offering to overwrite it. A deleted template still opens (read-only, with Restore).
- **After finishing** (`features/templates/TemplateOffer.tsx`): from a template with changes → "Update {name}?" with the change list, Keep as is, Update, or save as a new template; template gone → Save template; blank workout → "Keep this as a template?". Saving links the workout to the new template (`linkTemplate`).
- **One card, three modes.** `ExerciseCard` reads a `PlanEditor` context (`live` for the active workout, `plan` for the template editor, `view` for summaries and history). Edits go through one `PlanActions` interface (`createPlanActions`), so the add/replace picker and the custom-exercise form serve both workout and template (`?target=template`).
- **The editor keeps a draft** in local meta (`template_draft`), so leaving for the picker or closing the app loses nothing; a dirty draft is offered back in the Templates list.
- **Room for records.** `workout.records` (PRs, by exercise, metric and set) is in the schema now; nothing writes it yet. Cards show a `mark` slot on a set (history shows "PR" there).
- **Headline stat by what was done**: volume, else distance, else time, else reps, else sets (`headlineStat`), so a sled-push day is not "0 kg".
- **Starters (Push / Pull / Legs) are not stored.** They show when there are no templates and become a real template only when opened and saved.

## Why not
- A version number or a copy of the template on each workout: ids already identify every exercise and set, and `updatedAt` answers "changed since?".
- Separate template screens: two editors drift apart. One card in three modes keeps behaviour (keypad, reorder, set types) identical.
- Comparing the saved workout: skipped sets would read as deletions.
