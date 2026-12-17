import type { ExerciseSummary } from '@swole/shared';
import type { LibraryExercise } from '../exercises/library';

/**
 * The exercises on the Library shelf (ADR 0040), at most `limit`. First the ones most recently in
 * play, by the later of when you last trained one and when your own one was last saved (so an
 * exercise an agent has just made or changed comes first, live), with your favourites among them;
 * then favourites never trained; then the rest in the library's order. Each once.
 */
export function shelfExercises(
  all: readonly LibraryExercise[],
  favorites: ReadonlySet<string>,
  stats: ReadonlyMap<string, ExerciseSummary>,
  limit: number,
): LibraryExercise[] {
  const touched = (e: LibraryExercise) => {
    const trained = (stats.get(e.id)?.sessions ?? 0) > 0 ? (stats.get(e.id)?.lastAt ?? '') : '';
    const saved = e.changedAt ?? '';
    return trained > saved ? trained : saved;
  };
  const live = all.filter((e) => !e.deleted);
  const groups = [
    live.filter((e) => touched(e) !== '').sort((a, b) => touched(b).localeCompare(touched(a))),
    live.filter((e) => favorites.has(e.id)),
    live,
  ];
  const seen = new Set<string>();
  const out: LibraryExercise[] = [];
  for (const g of groups)
    for (const e of g) {
      if (out.length >= limit) return out;
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      out.push(e);
    }
  return out;
}
