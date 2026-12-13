import { useStore } from 'zustand';
import { useUserScope } from '../../user/UserScope';
import type { ActiveWorkoutActions, ActiveWorkoutState } from './active';

/** Select from the active workout. Re-renders only when the selected value changes. */
export function useActiveWorkout<T>(select: (s: ActiveWorkoutState) => T): T {
  return useStore(useUserScope().activeWorkout, select);
}

export const useWorkoutActions = (): ActiveWorkoutActions => useUserScope().activeWorkout.actions;
