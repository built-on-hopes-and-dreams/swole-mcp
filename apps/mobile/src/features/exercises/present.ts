import {
  equipmentLabel,
  formatSI,
  mainMuscleGroup,
  metric,
  muscleGroup,
  type ExerciseSummary,
  type MuscleGroupId,
  type ResolvedUnits,
} from '@swole/shared';
import type { LibraryExercise } from './library';

/** The group of the muscle that does most of the work ("Lats" for a pull-up), for the line under a name. */
export const mainGroup = (e: Pick<LibraryExercise, 'muscles'>): MuscleGroupId | null => mainMuscleGroup(e.muscles);

/** "Dumbbell · Chest", then "Yours" for one of your own unless `owner` is false (a card that marks it already). */
export function exerciseLine(e: LibraryExercise, owner = true): string {
  const g = mainGroup(e);
  return [e.equipment[0] ? equipmentLabel(e.equipment[0]) : null, g ? muscleGroup(g).label : null, owner && e.custom ? 'Yours' : null].filter(Boolean).join(' · ');
}

const PROGRESS_LABEL: Partial<Record<string, string>> = {
  e1rm: 'Best estimated 1RM',
  reps: 'Most reps',
  duration: 'Longest',
  distance: 'Furthest',
  pace: 'Fastest pace',
  speed: 'Top speed',
  height: 'Highest',
  level: 'Highest level',
  calories: 'Most calories',
};
/** The headline best: "Best estimated 1RM", "Most reps", "Fastest pace"; any other column reads "Best <column>". */
export const progressLabel = (s: ExerciseSummary): string =>
  PROGRESS_LABEL[s.progress.kind] ?? `Best ${metric(s.progress.kind as Exclude<typeof s.progress.kind, 'e1rm'>).label.toLowerCase()}`;

export function progressValue(s: ExerciseSummary, v: number | null, units: ResolvedUnits): string {
  if (v == null) return '–';
  const kind = s.progress.kind;
  if (kind === 'e1rm') return formatSI(units.load, v);
  if (kind === 'reps') return `${Math.round(v)} reps`;
  const q = metric(kind).quantity;
  if (q === 'count') return `${metric(kind).label} ${Math.round(v)}`;
  if (q === 'duration') return formatSI('clock', v);
  return formatSI(units[q], v, true);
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
