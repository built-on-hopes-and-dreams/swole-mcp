import { useStore } from 'zustand';
import type { WorkoutExercise } from '@swole/shared';
import { useUserScope } from '../../user/UserScope';
import type { PlanActions } from './planEdits';

/**
 * Which plan the exercise picker and "create exercise" change (ADR 0023): the running workout,
 * or the template open in the editor. Passed between screens as the `target` route param.
 */
export type PlanTarget = 'workout' | 'template';

export const planTargetOf = (param: string | undefined): PlanTarget => (param === 'template' ? 'template' : 'workout');

/** The target's actions and its exercises right now. */
export function usePlanTarget(target: PlanTarget): { actions: PlanActions; exercises: readonly WorkoutExercise[] } {
  const scope = useUserScope();
  const workout = useStore(scope.activeWorkout, (s) => s.workout?.exercises);
  const template = useStore(scope.templates.editor, (s) => s.draft?.exercises);
  return target === 'template'
    ? { actions: scope.templates.editor.actions, exercises: template ?? NONE }
    : { actions: scope.activeWorkout.actions, exercises: workout ?? NONE };
}

const NONE: readonly WorkoutExercise[] = [];
