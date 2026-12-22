/**
 * Log food's search (lifestyle 2.5 layers 1 and 2, D-1): the local catalogue and the user's own foods,
 * ranked with the user's history and the region's source order (2.14: the phone's locale region
 * decides it; there is no country on the profile). Reads are synchronous SQLite on the mirror.
 */
import { DIET } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { foodHistory, searchFoods } from '../../data/foodSearch';
import { foodBriefs, type FoodBrief } from './lists';

/** The phone's locale region ("IN" from en-IN), or null. */
export function localeRegion(locale = Intl.DateTimeFormat().resolvedOptions().locale): string | null {
  const m = /[-_]([A-Za-z]{2})(?:[-_]|$)/.exec(locale);
  return m ? m[1]!.toUpperCase() : null;
}

/** The source order the region's search ranks by (2.14 family main food order). */
export const regionOrder = (region = localeRegion()): readonly string[] => (region === 'IN' ? DIET.familyOrderIndia : DIET.familyOrderDefault);

/** Results for a query as list rows, best first. `meaning`: the foods nearest the query by meaning (useFoodMeaning), once known. */
export function findFoods(engine: Engine, query: string, today: string, limit: number, meaning?: ReadonlyMap<string, number>): FoodBrief[] {
  const ranked = searchFoods(engine.sql, engine.owner, query, { history: foodHistory(engine.sql, engine.owner, today), order: regionOrder(), limit, meaning });
  return foodBriefs(engine.sql, engine.owner, ranked.map((r) => r.id));
}
