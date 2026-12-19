import { useMemo, useSyncExternalStore } from 'react';
import type { ExercisePref, ExerciseSummary, StatContext } from '@swole/shared';
import type { BundledExercises } from '../../data/catalog';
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

/** Facts lookup for stats; a new function whenever the library changes, so memos recompute. */
export function useExerciseFacts(): StatContext['facts'] {
  const { library } = useUserScope();
  const v = useLibraryVersion();
  return useMemo(() => (id: string) => library.get(id), [library, v]);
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

/** The catalogue snapshot built into the app (scripts/catalog/build.ts). Read once, on first use. */
function loadBundledCatalog(): BundledExercises {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('./catalog-snapshot.json') as BundledExercises;
}

let bundled: Map<string, LibraryExercise> | null = null;
/** The catalogue as built into the app, for fixed data that can't wait for a signed-in user. */
export function bundledExercise(id: string): LibraryExercise | undefined {
  const base = loadBundledCatalog();
  bundled ??= new Map([
    ...(base.retired ?? []).map((e): [string, LibraryExercise] => [e.id, { ...e, custom: false, deleted: true, changedAt: null }]),
    ...base.exercises.map((e): [string, LibraryExercise] => [e.id, { ...e, custom: false, deleted: false, changedAt: null }]),
  ]);
  return bundled.get(id);
}
