import { customExerciseSchema, type CustomExercise, type Plan, type SetTypeId, type SharedWorkout, type WorkoutExercise } from '@swole/shared';

/** What copying needs from the user's library. */
export interface CopyLibrary {
  /** The user can log this exercise as it is (a catalogue exercise, or one of their own). */
  has: (exerciseId: string) => { setTypes: readonly SetTypeId[] } | undefined;
  /** Makes a copy of the friend's own exercise as one of the user's; resolves with its new id. */
  adopt: (doc: CustomExercise) => Promise<{ id: string; setTypes: readonly SetTypeId[] }>;
}

/**
 * S9: a friend's workout as a plan for the user's own template. Values the friend let the user
 * see become the plan's targets (weights only when they weren't hidden); notes and done marks
 * are never copied. A friend's own exercise is copied into the user's library first, once per
 * exercise, so the template points at something the user owns. An exercise that is neither
 * known nor sent along is left out, and counted, so the screen can say so.
 */
export async function planFromShared(
  w: SharedWorkout,
  friendExercises: readonly { id: string; doc: unknown }[],
  lib: CopyLibrary,
  uuid: () => string,
): Promise<{ plan: Plan; skipped: number }> {
  const docs = new Map(friendExercises.map((e) => [e.id, e.doc]));
  const adopted = new Map<string, { id: string; setTypes: readonly SetTypeId[] }>();
  const resolve = async (exerciseId: string) => {
    const own = lib.has(exerciseId);
    if (own) return { id: exerciseId, setTypes: own.setTypes };
    const done = adopted.get(exerciseId);
    if (done) return done;
    const doc = customExerciseSchema.safeParse(docs.get(exerciseId)).data;
    if (!doc) return null;
    const made = await lib.adopt(doc);
    adopted.set(exerciseId, made);
    return made;
  };
  let skipped = 0;
  const exercises: WorkoutExercise[] = [];
  for (const e of w.exercises) {
    const target = await resolve(e.exerciseId);
    if (!target) {
      skipped++;
      continue;
    }
    const setTypes = target.setTypes.length ? [...target.setTypes] : (['main'] as SetTypeId[]);
    exercises.push({
      id: uuid(),
      exerciseId: target.id,
      name: e.name,
      metrics: [...e.metrics],
      setTypes,
      display: {},
      note: '',
      templateExerciseId: null,
      sets: e.sets.map((s) => ({ id: uuid(), type: setTypes.includes(s.type) ? s.type : 'main', values: { ...s.values }, restSec: null, note: '', doneAt: null, templateSetId: null })),
    });
  }
  return { plan: { exercises }, skipped };
}
