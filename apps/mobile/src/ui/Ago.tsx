import { agoLabel } from '../features/agents/present';
import { useClockValue } from '../lib/useNow';

/**
 * "8 min ago" for a time, re-rendering only its own text when the label changes (ADR 0046), so a
 * list of them never redraws its screen every minute. `useAgo` for a label passed as a prop.
 */
export const useAgo = (iso: string | null): string => useClockValue(60_000, (now) => agoLabel(iso, now));

/** Text only: put it inside a `Label` or `Body`. */
export function Ago({ at }: { at: string | null }) {
  return useAgo(at);
}
