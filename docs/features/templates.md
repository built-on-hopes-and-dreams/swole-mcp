# Templates

**Status:** in progress
**Owner area:** mobile + shared + db

## What
Library → Templates: list, summary (view mode), create, edit with the workout's own cards, duplicate, delete/restore, start a workout. After a workout, offer to update its template with a list of changes, or save a blank workout as a template.

## Where
- shared: `packages/shared/src/templates.ts` (schema, `templateChanges`, `applyPlan`, `templateFromPlan`, `copyTemplate`, `uniqueTemplateName`, `workoutFromTemplate`).
- db: `templates`, `template_exercises`, `template_exercise_metrics`, `template_exercise_set_types`, `template_sets` (baseline, ADR 0047); on the phone, the mirror (docs/features/sync.md). Commands: `packages/shared/src/commands/templates.ts`; the editor's Save: `commands/edits.ts` (`templateEdits`).
- mobile: `src/features/templates/` (`templates.ts` store + editor, `hooks.ts`, `format.ts` change lines, `TemplateOffer.tsx`, `useOpenEditor.ts`); shared plan pieces in `features/workout/` (`PlanContext`, `planEdits`, `planTarget`, `PlanCards`).
- routes: `library/templates`, `workout/template/[id]` (summary), `workout/template/edit`, `workout/add?target=template`, `exercise/edit?target=template`.

## Decisions
- ADR 0023. Ids link workout and template; the plan (all sets) is diffed, not the saved record.
- Names are unique ignoring case and spaces; a clash offers "Push 2".
- Only the user's own templates are ever listed; with none, a screen says so in a few words and offers a new one (ADR 0098).
- A template's page is also the look before every workout with exercises (ADR 0098): `openPreview` (`features/workout/preview.ts`) opens it, for a routine's planned workout too; its Start is the only call of `actions.start` with a template (`format.test.ts`). `useTodaysPlan` shows today's targets, built by what `start` uses.

- Exercises with a progression rule show its type, since it sets their numbers, and are left out of the update offer (ADR 0069). Supersets carry over both ways (ADR 0070).

- Any form that asks for a template opens `TemplateSheet` (ADR 0101): search from nine on, the list as it is now.

## Gotchas
- Store code must stay RN-free (take the `Engine`, never import `data/open`) so node tests can run it on `testEngine`.
- The editor screen blocks leaving with unsaved changes (`usePreventRemove`); call its `allowLeave()` before navigating after a save.
- Update and Save as new template write the template and the workout link in one `db.write` (`fromWorkout.ts`): both or neither.
