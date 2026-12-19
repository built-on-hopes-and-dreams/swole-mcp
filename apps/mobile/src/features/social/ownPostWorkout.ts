import type { ItemRef } from '@swole/shared';
import type { FieldMark } from '../../data/marks';
import { useLocal } from '../../data/hooks';
import { useUserScope } from '../../user/UserScope';

/**
 * The parts of a workout every post of it shows (FeedCard's line names it). "With …" isn't here:
 * agents can't change who trained with you, and the post shows only accepted tags.
 */
const ALWAYS: FieldMark[] = [{ tbl: 'workouts', col: 'name' }];
/** And a post of the whole workout: how long, every exercise, its medals. */
const WHOLE: FieldMark[] = [
  ...ALWAYS,
  { tbl: 'workouts', col: 'started_at' },
  { tbl: 'workouts', col: 'ended_at' },
  { tbl: 'workout_exercises' },
  { tbl: 'workout_exercise_metrics' },
  { tbl: 'workout_sets' },
  { tbl: 'workout_records' },
];

/**
 * Which of the user's own workouts a post of theirs shows, and which parts of it, so the post page
 * lights up when an agent changes them (ADR 0030; the page reads again through serverViews). Null
 * for someone else's post, and for a share this phone doesn't hold (not pulled yet, or deleted).
 */
export function useOwnPostWorkout(ref: ItemRef, mine: boolean): { id: string; fields: FieldMark[] } | null {
  const { engine } = useUserScope();
  return useLocal(
    engine,
    ['shares'],
    () => {
      if (!mine) return null;
      // A workout shown as itself carries no note (the API sends one only with a share that includes it).
      if (ref.kind === 'workout') return { id: ref.id, fields: WHOLE };
      const share = engine.aggregates('share', { id: ref.id, archived_at: null })[0]?.value;
      if (!share) return null;
      const note: FieldMark[] = share.includeNote ? [{ tbl: 'workouts', col: 'note' }] : [];
      if (share.kind === 'workout') return { id: share.workoutId, fields: [...WHOLE, ...note] };
      // One exercise or one set: its heading and columns too. Its medals are left out: a change to
      // them can't be told apart from another exercise's.
      const inst = share.exerciseInstanceId!;
      const part: FieldMark[] =
        share.kind === 'set'
          ? [
              { tbl: 'workout_exercises', key: { id: inst }, col: 'name' },
              { tbl: 'workout_exercise_metrics', key: { workout_exercise_id: inst } },
              { tbl: 'workout_sets', key: { id: share.setId! } },
            ]
          : [
              { tbl: 'workout_exercises', key: { id: inst } },
              { tbl: 'workout_exercise_metrics', key: { workout_exercise_id: inst } },
              { tbl: 'workout_sets', key: { workout_exercise_id: inst } },
            ];
      return { id: share.workoutId, fields: [...ALWAYS, ...part, ...note] };
    },
    [mine, ref.kind, ref.id],
  );
}
