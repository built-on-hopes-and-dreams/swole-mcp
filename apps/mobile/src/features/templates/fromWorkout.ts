import type { Template, Workout } from '@swole/shared';
import type { LocalDb } from '../../data/local';
import type { ActiveWorkoutActions } from '../workout/active';
import type { TemplateStore } from './templates';

/**
 * What the recap's template offer writes (ADR 0023). Each is one transaction: the template and the
 * workout's link to it are both saved or neither is, so a failure can never leave a template
 * updated while its workout still offers the update (or the other way round).
 */
type Deps = { db: LocalDb; templates: Pick<TemplateStore, 'update' | 'fromPlan'>; actions: Pick<ActiveWorkoutActions, 'linkTemplate'> };

/** Writes the workout's plan into its template and links the workout to the new version. */
export function updateTemplateFrom({ db, templates, actions }: Deps, workoutId: string, templateId: string, plan: Workout): Template | null {
  return db.write(() => {
    const saved = templates.update(templateId, plan);
    if (saved) actions.linkTemplate(workoutId, saved.id, saved.updatedAt);
    return saved;
  });
}

/**
 * Saves the plan as a new template. A blank workout (or one whose template is gone) becomes "done
 * from" it; one from a live template keeps its link to that one.
 */
export function saveTemplateFrom({ db, templates, actions }: Deps, workoutId: string, plan: Workout, name: string, link: boolean): Template {
  return db.write(() => {
    const tpl = templates.fromPlan(plan, name);
    if (link) actions.linkTemplate(workoutId, tpl.id, tpl.updatedAt);
    return tpl;
  });
}
