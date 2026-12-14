import { useCallback } from 'react';
import { router } from 'expo-router';
import { useUserScope } from '../../user/UserScope';

/**
 * Starts a routine's planned workout from its template, linked to the routine so finishing it
 * counts (ADR 0025). Returns false when it can't: a workout is already running, or the template
 * is gone. Navigation never waits (ADR 0003).
 */
export function useStartRoutineWorkout() {
  const { activeWorkout, templates } = useUserScope();
  return useCallback(
    (p: { routineId: string; occurrence: number; templateId: string }): boolean => {
      if (activeWorkout.getState().workout) return false;
      const found = templates.get(p.templateId);
      if (!found || found.deleted) return false;
      activeWorkout.actions.start(found.template, { routineId: p.routineId, occurrence: p.occurrence });
      router.dismissTo('/');
      router.push('/workout/active');
      return true;
    },
    [activeWorkout, templates],
  );
}
