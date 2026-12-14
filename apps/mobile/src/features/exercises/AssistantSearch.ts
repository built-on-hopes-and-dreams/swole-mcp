import { useEffect, useState } from 'react';
import { ASSISTANT_IDLE_MS, askSearchFilter, type Assistant } from './assistant';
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
