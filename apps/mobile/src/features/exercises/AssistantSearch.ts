import { useEffect, useState } from 'react';
import { ASSISTANT_IDLE_MS, askCustomExercise, askSearchFilter, type Assistant, type CustomExerciseSuggestion } from './assistant';
import type { LibraryExercise } from './library';
import type { Embedder, MeaningIndex } from './meaning';
import type { SuggestedChip } from './search';

/**
 * Suggested chips from the assistant once the user has stopped typing for ~600 ms. Empty while there
 * is no assistant, while it thinks, or when its answer fails the schema check; an answer for an older
 * query is dropped. Layers 1 and 2 never wait for this.
 */
export function useAssistantChips(assistant: Assistant | null, query: string): readonly SuggestedChip[] {
  const text = query.trim();
  const [answer, setAnswer] = useState<{ query: string; chips: SuggestedChip[] } | null>(null);
  useEffect(() => {
    if (!assistant || text.length < 3) return;
    const ac = new AbortController();
    const timer = setTimeout(() => {
      askSearchFilter(assistant, text, ac.signal)
        .then((chips) => {
          if (!ac.signal.aborted) setAnswer({ query: text, chips });
        })
        .catch((e: unknown) => {
          if (!ac.signal.aborted) console.warn('[assistant] search filter failed:', e);
        });
    }, ASSISTANT_IDLE_MS);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [assistant, text]);
  return assistant && answer?.query === text ? answer.chips : NONE;
}
const NONE: readonly SuggestedChip[] = [];

/**
 * The assistant's fill for a new exercise, once the name has stopped changing for ~600 ms. Null
 * while there is no assistant, the name is short, or the answer failed its check.
 */
export function useExerciseFill(
  assistant: Assistant | null,
  name: string,
  ctx: { items: readonly LibraryExercise[]; index: MeaningIndex | null; embedder: Embedder | null },
): CustomExerciseSuggestion | null {
  const text = name.trim();
  const [answer, setAnswer] = useState<{ name: string; fill: CustomExerciseSuggestion | null } | null>(null);
  const { items, index, embedder } = ctx;
  useEffect(() => {
    if (!assistant || text.length < 3) return;
    const ac = new AbortController();
    const timer = setTimeout(() => {
      askCustomExercise(assistant, text, { items, index: index ?? EMPTY_INDEX, embedder: index ? embedder : null }, ac.signal)
        .then((fill) => {
          if (!ac.signal.aborted) setAnswer({ name: text, fill });
        })
        .catch((e: unknown) => {
          if (!ac.signal.aborted) console.warn('[assistant] exercise fill failed:', e);
        });
    }, ASSISTANT_IDLE_MS);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [assistant, text, items, index, embedder]);
  return assistant && answer?.name === text ? answer.fill : null;
}
const EMPTY_INDEX: MeaningIndex = { size: 0, scores: () => new Map() };
