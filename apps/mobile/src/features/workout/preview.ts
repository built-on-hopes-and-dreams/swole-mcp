import { router } from 'expo-router';
import { aggregateTables, type ScheduledRef, type Template, type WorkoutExercise } from '@swole/shared';
import { useLocal } from '../../data/hooks';
import { useUserScope } from '../../user/UserScope';
import { WORKOUT_TABLES, finishedRev } from './read';

/**
 * Every workout that has exercises is looked at before it starts (ADR 0098): the template's page shows it as it will be today,
 * and its Start is the only one there is. `scheduled`: the routine's planned workout it is for, so finishing it counts.
 */
export const openPreview = (templateId: string, scheduled?: ScheduledRef | null) =>
  router.push({ pathname: '/workout/template/[id]', params: { id: templateId, ...(scheduled ? { routine: scheduled.routineId, occurrence: String(scheduled.occurrence) } : {}) } });

const READS = [...aggregateTables('template'), ...aggregateTables('exercise'), ...aggregateTables('exercise_preference'), ...WORKOUT_TABLES];

/** The template's exercises as they would start now, today's targets worked out by their rules, under the template's own ids (what an agent's change lights). Worked out once the page is open (`ready`): until then the cards are skeletons, and need only its exercises. */
export function useTodaysPlan(template: Template | null, ready: boolean): readonly WorkoutExercise[] {
  const { engine, activeWorkout } = useUserScope();
  return useLocal(
    engine,
    READS,
    () => {
      const w = ready && template && activeWorkout.actions.preview(template);
      // A deleted one can't start: its plan as it was saved.
      if (!w) return template?.exercises ?? [];
      return w.exercises.map((e) => ({ ...e, id: e.templateExerciseId ?? e.id, sets: e.sets.map((s) => ({ ...s, id: s.templateSetId ?? s.id })) }));
    },
    [template, ready],
    () => `${engine.version(READS.filter((x) => !WORKOUT_TABLES.includes(x)))}|${finishedRev(engine)}`,
  );
}
