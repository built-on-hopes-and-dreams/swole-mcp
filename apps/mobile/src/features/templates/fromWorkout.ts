import type { Workout } from '@swole/shared';
import type { Engine } from '../../data/engine';
import type { ActiveWorkoutActions } from '../workout/active';
import type { TemplateStore } from './templates';

/**
 * What the recap's template offer writes (ADR 0023). Each is one command: the template and the
 * workout's link to it are both saved or neither is, so a failure can never leave a template
 * updated while its workout still offers the update (or the other way round).
 */
type Deps = { templates: Pick<TemplateStore, 'updateFromWorkout' | 'saveFromWorkout' | 'get'>; actions: Pick<ActiveWorkoutActions, 'planLinked'> };

/** Writes the workout's plan into its template and links the workout to the new version. */
export async function updateTemplateFrom({ templates, actions }: Deps, workoutId: string, templateId: string, plan: Workout): Promise<{ id: string; name: string } | null> {
  const links = await templates.updateFromWorkout(workoutId, plan);
  actions.planLinked(workoutId, templateId, links);
  const t = templates.get(templateId);
  return t ? { id: t.template.id, name: t.template.name } : null;
}

/**
 * Saves the plan as a new template. A blank workout (or one whose template is gone) becomes "done
 * from" it; one from a live template keeps its link to that one.
 */
export async function saveTemplateFrom({ templates, actions }: Deps, workoutId: string, plan: Workout, name: string, link: boolean): Promise<{ id: string; name: string }> {
  const { links, ...tpl } = await templates.saveFromWorkout(workoutId, plan, name, link);
  if (link) actions.planLinked(workoutId, tpl.id, links);
  return tpl;
}

/**
 * Whether the template was edited after this workout started from it (the offer warns that Update
 * replaces those edits): by this phone (its own commands since the start, synced or not), or by
 * another writer (a version of theirs past the one the workout started from).
 */
export function templateEditedSince(engine: Engine, templateId: string, w: Pick<Workout, 'startedAt' | 'templateVersion'>): boolean {
  if (w.templateVersion == null) return false;
  if (engine.changedHereSince('templates', { id: templateId }, w.startedAt)) return true;
  const foreign = engine.foreignVersion('templates', { id: templateId });
  return foreign != null && foreign.version > Number(w.templateVersion);
}
