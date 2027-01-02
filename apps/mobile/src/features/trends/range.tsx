import { useRef, useState } from 'react';
import { addDays, weeksEnding, type Week } from '@swole/shared';
import { Segmented } from '../../ui/Segmented';
import { useToday } from '../diet/days';
import { shortDate } from '../../lib/dates';

/** The ranges trends show: four and twelve whole weeks, within the reads' 92-day limit. */
export const LONG_RANGE = 84;
const RANGES = [
  { days: 28, label: '4 weeks' },
  { days: LONG_RANGE, label: '12 weeks' },
] as const;

export interface TrendRange {
  days: number;
  /** The range's first and last day; the last is today. */
  from: string;
  to: string;
  /** Its 7-day weeks, oldest first; the last ends today. */
  weeks: Week[];
}

/** The weeks a page of trends covers, and the switch that changes them. Every page of trends has this one. `start`: the days it opens with, those of the page before. */
export function useTrendRange(start: number = RANGES[0].days): { range: TrendRange; rangeSwitch: React.ReactElement } {
  const to = useToday();
  const [days, setDays] = useState<number>(RANGES.find((r) => r.days === start)?.days ?? RANGES[0].days);
  return {
    range: { days, from: addDays(to, -(days - 1)), to, weeks: weeksEnding(to, days / 7) },
    rangeSwitch: <Segmented label="Range" options={RANGES.map((r) => ({ value: r.days as number, label: r.label }))} value={days} onChange={setDays} />,
  };
}

/** "9 Dec – 15 Dec". */
export const weekText = (w: Week) => `${shortDate(w.from)} – ${shortDate(w.to)}`;

/** The last answer, until the next range's is read: switching ranges keeps the page, and what is picked on it, in place. */
export function useHeld<T>(answer: T | null): T | null {
  const held = useRef(answer);
  if (answer !== null) held.current = answer;
  return held.current;
}
