import { shareSchema, type ItemRef } from '@swole/shared';
import { useLocal } from '../../data/db';
import { useUserScope } from '../../user/UserScope';

/**
 * The parts of a workout every post of it shows (FeedCard's line names it). "With …" isn't here:
 * agents can't change who trained with you, and the post shows only accepted tags.
 */
const ALWAYS = ['name'];
/** And a post of the whole workout: how long, every exercise, its medals. */
const WHOLE = [...ALWAYS, 'startedAt', 'endedAt', 'exercises', 'records'];

/**
 * Which of the user's own workouts a post of theirs shows, and which parts of it, so the post page
 * lights up when an agent changes them (ADR 0030; the page reads again through serverViews). Null
 * for someone else's post, and for a share this phone doesn't hold (not pulled yet, or deleted).
 */
export function useOwnPostWorkout(ref: ItemRef, mine: boolean): { id: string; paths: string[] } | null {
  const { db } = useUserScope();
  return useLocal(
    db,
    ['shares'],
    (sql) => {
      if (!mine) return null;
      // A workout shown as itself carries no note (the API sends one only with a share that includes it).
      if (ref.kind === 'workout') return { id: ref.id, paths: WHOLE };
      const row = sql.getFirstSync<{ doc: string }>('SELECT doc FROM shares WHERE id = ? AND deleted_at IS NULL', ref.id);
      if (!row) return null;
      const share = shareSchema.parse(JSON.parse(row.doc));
      const note = share.includeNote ? ['note'] : [];
      if (share.kind === 'workout') return { id: share.workoutId, paths: [...WHOLE, ...note] };
      // One exercise or one set: its heading and columns too. Its medals are left out: records carry
      // no id, so a change to them can't be told apart from another exercise's.
      const ex = `exercises/${share.exerciseInstanceId}`;
      const part = share.kind === 'set' ? [`${ex}/name`, `${ex}/metrics`, `${ex}/sets/${share.setId}`] : [ex];
      return { id: share.workoutId, paths: [...ALWAYS, ...part, ...note] };
    },
    [mine, ref.kind, ref.id],
  );
}
