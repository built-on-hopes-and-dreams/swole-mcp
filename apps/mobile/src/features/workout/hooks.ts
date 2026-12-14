import { useMemo } from 'react';
import { useStore } from 'zustand';
import { useUserScope } from '../../user/UserScope';
import type { ActiveWorkoutActions, ActiveWorkoutState } from './active';

/** Select from the active workout. Re-renders only when the selected value changes. */
export function useActiveWorkout<T>(select: (s: ActiveWorkoutState) => T): T {
  return useStore(useUserScope().activeWorkout, select);
}

export const useWorkoutActions = (): ActiveWorkoutActions => useUserScope().activeWorkout.actions;

/** Which workout is running, without its sets. */
export interface RunningWorkout {
  id: string;
  name: string;
  templateId: string | null;
  /** The routine it was started for, if any (ADR 0025). */
  routineId: string | null;
}

/**
 * The running workout's identity, for screens that only say that one is running (Home, a
 * template's page). Unlike `useActiveWorkout((s) => s.workout)` it doesn't re-render on every
 * ticked set or typed value: those screens stay mounted under the workout screen, and re-rendering
 * them on each tick made ticks show late.
 */
export function useRunningWorkout(): RunningWorkout | null {
  const id = useActiveWorkout((s) => s.workout?.id ?? null);
  const name = useActiveWorkout((s) => s.workout?.name ?? '');
  const templateId = useActiveWorkout((s) => s.workout?.templateId ?? null);
  const routineId = useActiveWorkout((s) => s.workout?.scheduled?.routineId ?? null);
  return useMemo(() => (id ? { id, name, templateId, routineId } : null), [id, name, templateId, routineId]);
}
