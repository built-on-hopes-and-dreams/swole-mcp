import { cosine } from '@swole/shared';
import type { LibraryExercise } from './library';
import { NO_FILTERS, NO_SESSION, chipsOf, exerciseRanker, openChips, readQuery, type SearchContext } from './search';

/**
 * The golden queries meaning search must get right, from SwoleGPT's MiniLM test
 * (exercise-search-golden.test.ts). Used to compare embedding models before one is fixed (design:
 * "multi-qa-MiniLM is compared with MiniLM before choosing"), on the whole catalogue with the
 * phone's own ranker.
 */
export interface GoldenCase {
  query: string;
  /** This exercise comes first. */
  first?: string;
  /** These exercises fill the first places, in any order. */
  topSet?: readonly string[];
}

export const GOLDEN_CASES: readonly GoldenCase[] = [
  { query: 'seated chest fly', first: 'cat-butterfly' },
  { query: 'bench', first: 'cat-bench' },
  { query: 'rdl', first: 'cat-rdl' },
  { query: 'romanian deadlift', first: 'cat-rdl' },
  { query: 'reverse flies', topSet: ['cat-reverse-flyes', 'cat-reverse-machine-flyes', 'cat-cable-rear-delt-fly'] },
  {
    query: 'chest fly',
    topSet: ['cat-butterfly', 'cat-dumbbell-flyes', 'cat-bodyweight-flyes', 'cat-incline-dumbbell-flyes', 'cat-decline-dumbbell-flyes', 'cat-flat-bench-cable-flyes'],
  },
];

export interface GoldenResult {
  query: string;
  pass: boolean;
  /** Where each expected exercise landed (1 = first; 0 = not listed). */
  places: Record<string, number>;
  top: string[];
}

/** Ranks every golden query with meaning from `vectors` (catalogue rows and query texts). */
export function runGolden(
  items: readonly LibraryExercise[],
  vectors: { rows: Readonly<Record<string, ArrayLike<number>>>; queries: Readonly<Record<string, ArrayLike<number>>> },
  cases: readonly GoldenCase[] = GOLDEN_CASES,
): GoldenResult[] {
  const ctx: SearchContext = { mode: 'browse', favorites: new Set(), sessions: new Map(), lastDone: new Map(), session: NO_SESSION, now: 0 };
  return cases.map((c) => {
    const qv = vectors.queries[c.query];
    if (!qv) throw new Error(`no vector for the query "${c.query}"`);
    const meaning = new Map<string, number>();
    for (const e of items) {
      const rv = vectors.rows[e.id];
      if (rv) meaning.set(e.id, cosine(qv, rv));
    }
    const suggested = openChips(chipsOf(readQuery(c.query)), NO_FILTERS);
    const ranked = exerciseRanker.rank({ items, query: c.query, filters: NO_FILTERS, ctx, suggested, meaning }).map((e) => e.id);
    const want = c.first ? [c.first] : [...(c.topSet ?? [])];
    const places = Object.fromEntries(want.map((id) => [id, ranked.indexOf(id) + 1]));
    const pass = c.first ? ranked[0] === c.first : want.every((id) => places[id]! >= 1 && places[id]! <= want.length);
    return { query: c.query, pass, places, top: ranked.slice(0, Math.max(3, want.length)) };
  });
}
