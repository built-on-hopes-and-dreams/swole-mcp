import { useEffect, useMemo, useState } from 'react';
import { foodMeaningSource, type FoodMeaningSource } from '../../data/foodMeaning';
import { useUserScope } from '../../user/UserScope';
import { MEANING_DEBOUNCE_MS, useAgreedEmbedder } from '../exercises/MeaningSearch';

/**
 * The one meaning path for food queries (lifestyle 2.5 layer 2): the phone's MiniLM, once it agreed
 * with the shipped vectors (the same model the exercise search uses), against the catalogue's and the
 * user's own foods. Null with no agreed model.
 */
export function useFoodMeaningSource(): FoodMeaningSource | null {
  const { engine } = useUserScope();
  const embedder = useAgreedEmbedder();
  return useMemo(() => (embedder ? foodMeaningSource(engine.sql, engine.owner, () => engine.catalogRev('foods'), embedder) : null), [engine, embedder]);
}

/**
 * The foods nearest a query by meaning, once the user pauses typing. Undefined while there is no
 * model, no food vectors, an empty box, or no answer yet for this exact query, so a stale answer never
 * ranks a newer one; search is then words alone.
 */
export function useFoodMeaning(query: string): ReadonlyMap<string, number> | undefined {
  const source = useFoodMeaningSource();
  const text = query.trim();
  const [answer, setAnswer] = useState<{ query: string; nearest: ReadonlyMap<string, number> } | null>(null);
  useEffect(() => {
    if (!source || text === '') return;
    let live = true;
    const timer = setTimeout(() => {
      source
        .nearest(text)
        .then((nearest) => {
          if (live && nearest) setAnswer({ query: text, nearest });
        })
        .catch((e: unknown) => console.warn('[meaning] food query embedding failed:', e));
    }, MEANING_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [source, text]);
  return answer && answer.query === text && source ? answer.nearest : undefined;
}
