import type { BundledExercises } from '../../data/catalog';
import type { LibraryExercise } from './library';

// Kept apart from catalog.ts (the library's React hooks), so plain data such as the starter plans
// reads it without loading the user scope, the profile or any native module.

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
