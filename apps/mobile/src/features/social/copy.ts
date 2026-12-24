import { adoptedExercise, tidySupersets, type CustomExercise, type Plan, type SetTypeId, type SharedWorkout, type WorkoutExercise } from '@swole/shared';
import type { GroupCommand } from '../../data/engine';

/** The user can log this exercise as it is (a catalogue exercise, or one of their own): its set types. */
export type OwnExerciseLookup = (exerciseId: string) => { setTypes: readonly SetTypeId[] } | undefined;

/**
 * S9: a friend's workout as a plan for the user's own template. Values the friend let the user
 * see become the plan's targets (weights only when they weren't hidden); notes and done marks
 * are never copied. A friend's own exercise is copied into the user's library, once per
 * exercise, by a create_exercise in `adopt`, so the template points at something the user owns:
 * send `adopt` and the template's create in one group (TemplateStore.fromPlan), so both land or
 * neither does. An exercise that is neither known nor sent along is left out, and counted, so the
 * screen can say so. `ids.changeId` names each adopting command; `ids.uuid` the plan's own rows.
 */
export function planFromShared(
  w: SharedWorkout,
  friendExercises: readonly CustomExercise[],
  has: OwnExerciseLookup,
  ids: { uuid: () => string; changeId: () => string },
): { plan: Plan; adopt: GroupCommand[]; skipped: number } {
  const docs = new Map(friendExercises.map((e) => [e.id, e]));
  const adopted = new Map<string, { id: string; setTypes: readonly SetTypeId[] }>();
  const adopt: GroupCommand[] = [];
  const resolve = (exerciseId: string) => {
    const own = has(exerciseId);
    if (own) return { id: exerciseId, setTypes: own.setTypes };
    const done = adopted.get(exerciseId);
    if (done) return done;
    const doc = docs.get(exerciseId);
    if (!doc) return null;
    const made = adoptedExercise(doc, ids.changeId());
    adopt.push(made.command);
    adopted.set(exerciseId, made);
    return made;
  };
  // The friend's superset gets an id of its own in the user's plan.
  const supersets = new Map(w.exercises.flatMap((e) => (e.supersetId ? [[e.supersetId, ids.uuid()] as const] : [])));
  let skipped = 0;
  const exercises: WorkoutExercise[] = [];
  for (const e of w.exercises) {
    const target = resolve(e.exerciseId);
    if (!target) {
      skipped++;
      continue;
    }
    const setTypes = target.setTypes.length ? [...target.setTypes] : (['main'] as SetTypeId[]);
    exercises.push({
      id: ids.uuid(),
      exerciseId: target.id,
      name: e.name,
      metrics: [...e.metrics],
      setTypes,
      display: {},
      note: '',
      templateExerciseId: null,
      supersetId: e.supersetId ? supersets.get(e.supersetId)! : null,
      progression: null,
      sets: e.sets.map((s) => ({ id: ids.uuid(), type: setTypes.includes(s.type) ? s.type : 'main', values: { ...s.values }, restSec: null, note: '', doneAt: null, templateSetId: null, turn: s.turn ?? null })),
    });
  }
  return { plan: { exercises: tidySupersets(exercises) }, adopt, skipped };
}
