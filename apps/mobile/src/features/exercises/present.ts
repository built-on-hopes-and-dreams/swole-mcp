import {
  equipmentLabel,
  formatSI,
  mainMuscleGroup,
  metric,
  muscleGroup,
  type EquipmentId,
  type ExerciseSummary,
  type GlyphSlot,
  type MuscleGroupId,
  type ResolvedUnits,
} from '@swole/shared';
import type { LibraryExercise } from './library';
import { shortDate } from '../../lib/dates';

/** The group of the muscle that does most of the work ("Lats" for a pull-up), for the line under a name. */
export const mainGroup = (e: Pick<LibraryExercise, 'muscles'>): MuscleGroupId | null => mainMuscleGroup(e.muscles);

/** "Dumbbell · Chest", then "Yours" for one of your own unless `owner` is false (a card that marks it already). */
export function exerciseLine(e: LibraryExercise, owner = true): string {
  const g = mainGroup(e);
  return [e.equipment[0] ? equipmentLabel(e.equipment[0]) : null, g ? muscleGroup(g).label : null, owner && e.custom ? 'Yours' : null].filter(Boolean).join(' · ');
}

/** What each kind of equipment is drawn as. Every one has its picture: a new one without doesn't compile. */
const DONE_WITH: Record<EquipmentId, GlyphSlot> = {
  barbell: 'barbell',
  'ez-bar': 'barbell',
  'trap-bar': 'barbell',
  dumbbell: 'dumbbell',
  kettlebell: 'kettlebell',
  cable: 'cable',
  rope: 'bodyweight',
  machine: 'machine',
  sled: 'machine',
  bodyweight: 'bodyweight',
  'pull-up-bar': 'bodyweight',
  'dip-bars': 'bodyweight',
  bench: 'bodyweight',
  box: 'bodyweight',
  bands: 'band',
  suspension: 'band',
  'medicine-ball': 'ball',
  'exercise-ball': 'ball',
  'foam-roller': 'roller',
  'ab-wheel': 'ball',
  treadmill: 'cardio',
  bike: 'bike',
  rower: 'machine',
  elliptical: 'cardio',
  'stair-climber': 'cardio',
  'jump-rope': 'cardio',
  plate: 'plate',
  belt: 'plate',
  chains: 'plate',
  strongman: 'plate',
  other: 'muscle',
};

/** An exercise in a list, by what it is done with, the same thing its line names first. */
export const exerciseGlyph = (e: Pick<LibraryExercise, 'equipment'> | null | undefined): GlyphSlot => DONE_WITH[e?.equipment[0] ?? 'other'];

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

/** "14 sets · 3 Dec" for a list row. */
export function historyLine(s: ExerciseSummary | undefined): string | null {
  if (!s || s.sessions === 0) return null;
  return `${s.sets} ${s.sets === 1 ? 'set' : 'sets'} · ${shortDate(s.lastAt!)}`;
}
