import { useMemo, useSyncExternalStore } from 'react';
import type { ExercisePref, ExerciseSummary, StatContext } from '@swole/shared';
import { useLocal } from '../../data/hooks';
import { useProfile } from '../profile/data';
import { useUserScope } from '../../user/UserScope';
import { finishedRev } from '../workout/read';
import type { LibraryExercise } from './library';
import { STATS_TABLES, readExerciseStats } from './stats';

/** Re-render when the user's exercise library changes (catalogue pull, own edit, favourite). */
function useLibraryVersion() {
  const { library } = useUserScope();
  return useSyncExternalStore(library.subscribe, library.version);
}

/** Every exercise to pick from, by name. */
export function useExercises(): readonly LibraryExercise[] {
  const { library } = useUserScope();
  const v = useLibraryVersion();
  return useMemo(() => library.all(), [library, v]);
}

/** One exercise by id, deleted ones included (history still names them). */
export function useExercise(id: string): LibraryExercise | undefined {
  const { library } = useUserScope();
  const v = useLibraryVersion();
  return useMemo(() => library.get(id), [library, id, v]);
}

/** Any exercise by id, read as the library changes (a shared post's photos). */
export function useExerciseLookup(): (id: string) => LibraryExercise | undefined {
  const { library } = useUserScope();
  const v = useLibraryVersion();
  return useMemo(() => (id: string) => library.get(id), [library, v]);
}

/**
 * What every total, chart and muscle picture is worked out from, beside the body weight: the exercises'
 * facts and the set types the user counts (ADR 0068). New whenever either changes, so memos recompute.
 */
export type StatBasis = Pick<StatContext, 'facts' | 'counted'>;
export function useStatBasis(): StatBasis {
  const { library } = useUserScope();
  const v = useLibraryVersion();
  return useMemo(() => ({ facts: (id: string) => library.get(id), counted: library.counted() }), [library, v]);
}

export function useExercisePrefs(): ReadonlyMap<string, ExercisePref> {
  const { library } = useUserScope();
  const v = useLibraryVersion();
  return useMemo(() => library.prefs(), [library, v]);
}

/** The user's settings for one exercise (favourite, pinned note, units, default rest), if any. */
export function useExercisePref(id: string): ExercisePref | undefined {
  return useExercisePrefs().get(id);
}

/** Ids the user starred. */
export function useFavorites(): ReadonlySet<string> {
  const prefs = useExercisePrefs();
  return useMemo(() => new Set([...prefs.values()].filter((p) => p.favorite).map((p) => p.exerciseId)), [prefs]);
}

/** Per-exercise summary of the user's own history (sets, last done, trend), kept up to date by the stats cache. */
export function useExerciseStats(): ReadonlyMap<string, ExerciseSummary> {
  const { engine, library } = useUserScope();
  const bodyMassKg = useProfile().profile.bodyMassKg ?? null;
  // Read again when a finished workout or an exercise changes, never on the running workout's ticks.
  return useLocal(engine, STATS_TABLES, () => readExerciseStats(engine, library, bodyMassKg), [library, bodyMassKg], () => `${finishedRev(engine)}|${library.version()}`);
}
