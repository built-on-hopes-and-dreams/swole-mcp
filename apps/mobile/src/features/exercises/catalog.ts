import type { StatContext } from '@swole/shared';
import { DUMMY_CATALOG } from './dummy-catalog';
import type { CatalogExercise } from './types';

const byId = new Map<string, CatalogExercise>(DUMMY_CATALOG.map((e) => [e.id, e as CatalogExercise]));

/** Catalog access. Synchronous so workout screens never wait; backed by dummy data for now. */
export const catalog = {
  all: (): readonly CatalogExercise[] => DUMMY_CATALOG as readonly CatalogExercise[],
  get: (id: string): CatalogExercise | undefined => byId.get(id),
};

export const catalogFacts: StatContext['facts'] = (id) => byId.get(id);
