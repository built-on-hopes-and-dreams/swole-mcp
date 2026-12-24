/** What the superset commands of a workout and of a template share (ADR 0070): their input, and the checks on it. */
import { z } from 'zod';
import type { BaseTx } from '../db/tx.ts';
import { PLAN_SETS_MAX, type WorkoutExercise } from '../workout.ts';
import { SUPERSET_MAX, blockOf, withSuperset, withoutSuperset } from '../supersets.ts';
import { CommandError } from './define.ts';

export const supersetFields = {
  instanceIds: z.array(z.uuid()).min(2).max(SUPERSET_MAX).describe('Its exercises, in order (A, B, C…). One that was in it and is left out leaves it.'),
  setIds: z.array(z.uuid()).max(SUPERSET_MAX * PLAN_SETS_MAX).optional().describe('Every set of those exercises in the order they are done. Left out: the order it has, with exercises that join added round by round; a new one goes round by round.'),
  supersetId: z.uuid().optional().describe("The superset's id (an editor's draft names its own). Left out: the one the first exercise is in, else a new one."),
  keepRests: z.boolean().default(false).describe('Leave the rests as they are. Otherwise the superset rests after each round only, the longest rest any of its sets had.'),
};
const input = z.object(supersetFields);

/** The plan with that superset. */
export function supersetMade<E extends WorkoutExercise>(exercises: readonly E[], i: z.output<typeof input>, tx: Pick<BaseTx, 'uuid'>): E[] {
  const byId = new Map(exercises.map((e) => [e.id, e]));
  i.instanceIds.forEach((id, at) => {
    if (!byId.has(id)) throw new CommandError('not_found', `No exercise with instance id ${id} here`, { path: ['instanceIds', at] });
  });
  if (new Set(i.instanceIds).size !== i.instanceIds.length) throw new CommandError('invalid', 'An exercise is in it twice', { path: ['instanceIds'] });
  if (i.setIds) {
    const has = new Set(i.instanceIds.flatMap((id) => byId.get(id)!.sets.map((s) => s.id)));
    if (i.setIds.length !== has.size || new Set(i.setIds).size !== has.size || i.setIds.some((id) => !has.has(id)))
      throw new CommandError('invalid', "setIds must be every set of the superset's exercises, each once", { path: ['setIds'] });
  }
  const own = blockOf(exercises, i.instanceIds[0]!);
  return withSuperset(exercises, { id: i.supersetId ?? (own?.superset ? own.key : tx.uuid()), instanceIds: i.instanceIds, setIds: i.setIds, keepRests: i.keepRests });
}

export const splitFields = { instanceId: z.uuid().describe('Any exercise of the superset.'), keepRests: supersetFields.keepRests };

export function supersetSplit<E extends WorkoutExercise>(exercises: readonly E[], i: { instanceId: string; keepRests: boolean }): E[] {
  if (!blockOf(exercises, i.instanceId)?.superset) throw new CommandError('invalid', 'This exercise is in no superset', { path: ['instanceId'] });
  return withoutSuperset(exercises, i.instanceId, i.keepRests);
}
