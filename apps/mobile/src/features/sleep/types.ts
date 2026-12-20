/**
 * The shapes `list_sleep` returns (packages/shared commands/sleep.ts), as the screens read them. The
 * command's output schema leaves nights, regularity, jet lag, baselines and comparisons open
 * (`z.unknown()`), so these name what its handler builds; nothing here computes a figure.
 */
import type { Baseline, CommandOutput, NightMetrics, Regularity, SleepStage, TagComparison } from '@swole/shared';

export type SleepList = CommandOutput<'list_sleep'>;

export interface SleepNight {
  id: string;
  version: string;
  day: string;
  isMain: boolean;
  /** False when another source's record of the same night is preferred (principle 8). */
  shown: boolean;
  sourceId: string;
  manual: boolean;
  startAt: string;
  endAt: string;
  metrics: NightMetrics;
  vitals: { vitalId: string; value: number; method: string }[];
  tags: string[];
  checkin: { day: string; at: string; rested: number; quality: number; note: string; tags: string[] } | null;
}

export const nightsOf = (s: SleepList | null): SleepNight[] => (s?.nights ?? []) as SleepNight[];
export const baselinesOf = (s: SleepList | null): Baseline[] => (s?.baselines ?? []) as Baseline[];
export const comparisonsOf = (s: SleepList | null): TagComparison[] => (s?.comparisons ?? []) as TagComparison[];
export const regularityOf = (s: SleepList | null): Regularity | null => (s?.regularity ?? null) as Regularity | null;
export const jetLagOf = (s: SleepList | null): { minutes: number; workNights: number; freeNights: number } | null =>
  (s?.socialJetLag ?? null) as { minutes: number; workNights: number; freeNights: number } | null;

export type { SleepStage };
