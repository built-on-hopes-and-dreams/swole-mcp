import { useEffect, useRef, useState } from 'react';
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

/** The assistant's fill for one name: the fields so far, then the whole answer with muscles. */
export interface ExerciseFill {
  name: string;
  fields: Partial<CustomExerciseSuggestion>;
  done: boolean;
  /** The whole answer failed its check (or the model failed): what streamed in must come out. */
  failed?: boolean;
}

/**
 * The assistant's fill for a new exercise, once the name has stopped changing for ~600 ms. Fields
 * arrive one by one as the model writes them ("fields filling in as they come"); muscles come last,
 * copied from the nearest catalogue exercise. Null while there is no assistant, the name is short,
 * or nothing has arrived for this name; an answer for an older name is dropped.
 */
export function useExerciseFill(
  assistant: Assistant | null,
  name: string,
  ctx: { items: readonly LibraryExercise[]; index: MeaningIndex | null; embedder: Embedder | null },
): ExerciseFill | null {
  const text = name.trim();
  const [answer, setAnswer] = useState<ExerciseFill | null>(null);
  // Read when asking, not a reason to ask again: a sync or a rebuilt index mustn't redo an answer
  // for the same name (and a failed redo mustn't take back a good one).
  const context = useRef(ctx);
  useEffect(() => {
    context.current = ctx;
  });
  useEffect(() => {
    if (!assistant || text.length < 3) return;
    const ac = new AbortController();
    const timer = setTimeout(() => {
      const { items, index, embedder } = context.current;
      askCustomExercise(assistant, text, { items, index: index ?? EMPTY_INDEX, embedder: index ? embedder : null }, ac.signal, (fields) => {
        if (!ac.signal.aborted) setAnswer({ name: text, fields, done: false });
      })
        .then((fill) => {
          if (ac.signal.aborted) return;
          setAnswer(fill ? { name: text, fields: fill, done: true } : { name: text, fields: {}, done: true, failed: true });
        })
        .catch((e: unknown) => {
          if (ac.signal.aborted) return;
          console.warn('[assistant] exercise fill failed:', e);
          setAnswer({ name: text, fields: {}, done: true, failed: true });
        });
    }, ASSISTANT_IDLE_MS);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [assistant, text]);
  return assistant && answer?.name === text ? answer : null;
}
const EMPTY_INDEX: MeaningIndex = { size: 0, scores: () => new Map() };
