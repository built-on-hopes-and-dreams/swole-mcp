import {
  equipmentLabel,
  formatSI,
  muscleGroup,
  muscleGroupShares,
  type ExerciseSummary,
  type MuscleGroupId,
  type ResolvedUnits,
} from '@swole/shared';
import type { LibraryExercise } from './library';

/** The group that does most of the work ("Chest"), for the line under a name. */
export function mainGroup(e: Pick<LibraryExercise, 'muscles'>): MuscleGroupId | null {
  let best: [MuscleGroupId, number] | null = null;
  for (const [g, s] of muscleGroupShares(e.muscles)) if (!best || s > best[1]) best = [g, s];
  return best?.[0] ?? null;
}

/** "Dumbbell · Chest" */
export function exerciseLine(e: LibraryExercise): string {
  const g = mainGroup(e);
  return [e.equipment[0] ? equipmentLabel(e.equipment[0]) : null, g ? muscleGroup(g).label : null, e.custom ? 'Yours' : null].filter(Boolean).join(' · ');
}

const PROGRESS_LABEL = { e1rm: 'Best estimated 1RM', reps: 'Most reps', duration: 'Longest', distance: 'Furthest' } as const;
export const progressLabel = (s: ExerciseSummary) => PROGRESS_LABEL[s.progress.kind];

export function progressValue(s: ExerciseSummary, v: number | null, units: ResolvedUnits): string {
  if (v == null) return '–';
  switch (s.progress.kind) {
    case 'e1rm':
      return formatSI(units.load, v);
    case 'reps':
      return `${Math.round(v)} reps`;
    case 'duration':
      return formatSI('clock', v);
    case 'distance':
      return formatSI(units.distance, v);
  }
}

export function shortDate(iso: string | null): string {
  if (!iso) return '–';
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "14 sets · 3 Dec" for a list row. */
export function historyLine(s: ExerciseSummary | undefined): string | null {
  if (!s || s.sessions === 0) return null;
  return `${s.sets} ${s.sets === 1 ? 'set' : 'sets'} · ${shortDate(s.lastAt)}`;
}
