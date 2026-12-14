# Templates

**Status:** in progress
**Owner area:** mobile + shared + db

## What
Library → Templates: list, summary (view mode), create, edit with the workout's own cards, duplicate, delete/restore, start a workout. After a workout, offer to update its template with a list of changes, or save a blank workout as a template.

## Where
- shared: `packages/shared/src/templates.ts` (schema, `templateChanges`, `applyPlan`, `templateFromPlan`, `copyTemplate`, `uniqueTemplateName`, `workoutFromTemplate`).
- db: `supabase/migrations/20261214102919_workout_templates.sql`; local `templates` table (migration 3 in `data/local.ts`), pull in `data/pull.ts`.
- mobile: `src/features/templates/` (`templates.ts` store + editor, `hooks.ts`, `format.ts` change lines, `TemplateOffer.tsx`, `useOpenEditor.ts`, `starters.ts`); shared plan pieces in `features/workout/` (`PlanContext`, `planEdits`, `planTarget`, `PlanCards`).
- routes: `library/templates`, `workout/template/[id]` (summary), `workout/template/edit`, `workout/add?target=template`, `exercise/edit?target=template`.

## Decisions
- ADR 0023. Ids link workout and template; the plan (all sets) is diffed, not the saved record.
- Names are unique ignoring case and spaces; a clash offers "Push 2".
- Starters are suggestions, saved only when the user saves them.

## Gotchas
- Store code must stay RN-free (import `data/local`, `data/outbox`, never `data/db` or `data/sync`) so node tests can run it.
- The editor screen blocks leaving with unsaved changes (`usePreventRemove`); call its `allowLeave()` before navigating after a save.
- Update and Save as new template write the template and the workout link in one `db.write` (`fromWorkout.ts`): both or neither.
