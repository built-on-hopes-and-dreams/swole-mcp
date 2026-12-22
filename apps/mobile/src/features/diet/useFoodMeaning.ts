import { useEffect, useState } from 'react';
import { foodMeaningIndex } from '../../data/foodMeaning';
import { useUserScope } from '../../user/UserScope';
import { MEANING_DEBOUNCE_MS, useAgreedEmbedder } from '../exercises/MeaningSearch';

/**
 * The foods nearest a query by meaning (lifestyle 2.5 layer 2), once the user pauses typing: the
 * query embedded by the phone's MiniLM (the same model the exercise search uses, after it agreed with
 * the shipped vectors) against the food pack's vectors. Undefined while there is no model, no food
 * vectors, an empty box, or no answer yet for this exact query, so a stale answer never ranks a newer
 * one; search is then words alone.
 */
export function useFoodMeaning(query: string): ReadonlyMap<string, number> | undefined {
  const { engine } = useUserScope();
  const embedder = useAgreedEmbedder();
  const text = query.trim();
  const [answer, setAnswer] = useState<{ query: string; nearest: ReadonlyMap<string, number> } | null>(null);
  useEffect(() => {
    if (!embedder || text === '') return;
    const index = foodMeaningIndex(engine.sql, engine.catalogRev('foods'), embedder.model);
    if (index.size === 0) return;
    let live = true;
    const timer = setTimeout(() => {
      embedder
        .embed(text)
        .then((v) => {
          if (live) setAnswer({ query: text, nearest: index.nearest(v) });
        })
        .catch((e: unknown) => console.warn('[meaning] food query embedding failed:', e));
    }, MEANING_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [embedder, engine, text]);
  return answer && answer.query === text && embedder ? answer.nearest : undefined;
}
