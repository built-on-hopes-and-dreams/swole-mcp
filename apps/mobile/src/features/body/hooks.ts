/**
 * The body screens' reads, from the phone's mirror and kept live (an agent's weigh-in, body-fat
 * reading or measurement over MCP shows at once, X-5): weight, trend, rate, body fat and tape through
 * `list_body` (one source per rule: the trend and the Navy estimate are the shared handler's), cycle
 * markers as rows (B-7, the app's own; agents never see them).
 */
import { useMemo } from 'react';
import { TAPE_MEASUREMENTS, addDays } from '@swole/shared';
import { dayOfAt, seriesKey } from './format';
import { latestReadings, type Reading, type Series } from './rounds';

export { dayOfAt };
import { useLocal } from '../../data/hooks';
import { useQuery } from '../../data/query';
import { useUserScope } from '../../user/UserScope';
import { useLifestyleSettings } from '../diet/hooks';

/** Ranges the body charts show, days (list_body reads at most 366). */
export const BODY_RANGES = [
  { days: 28, label: '4 weeks' },
  { days: 91, label: '3 months' },
  { days: 182, label: '6 months' },
  { days: 366, label: '1 year' },
] as const;

export const BODY_TABLES = ['body_measurements', 'body_fat_readings', 'body_composition_readings', 'cycle_markers'] as const;

/** list_body for the `days` ending on `day`. */
export function useBody(day: string, days: number) {
  const { engine } = useUserScope();
  return useQuery(engine, 'list_body', { fromDay: addDays(day, -(days - 1)), toDay: day });
}

export interface CycleDay {
  id: string;
  day: string;
  flow: string;
}

/** Period days in a range when cycle markers are on (off by default, B-7), else none. */
export function useCycleDays(from: string, to: string): CycleDay[] {
  const { engine } = useUserScope();
  const on = useLifestyleSettings()?.cycleMarkersEnabled ?? false;
  return useLocal(
    engine,
    ['cycle_markers'],
    () => (on ? engine.read('cycle_markers', { day: { gte: from, lte: to } }, [['day', 'asc']]).map((r) => ({ id: String(r.id), day: String(r.day).slice(0, 10), flow: String(r.flow_id) })) : []),
    [on, from, to],
  );
}

/** The day the current plan's phase started (the trend's "change over the phase"), from get_nutrition_plan. */
export function usePhaseStart(day: string): { from: string; phase: string } | null {
  const { engine } = useUserScope();
  const plan = useQuery(engine, 'get_nutrition_plan', { day }).data?.current ?? null;
  return useMemo(() => (plan ? { from: plan.effectiveFrom, phase: plan.phase } : null), [plan?.effectiveFrom, plan?.phase]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** The day of the latest tape measurement, for "next measurements due" (2.10). */
export function useLastMeasurementDay(): string | null {
  const { engine } = useUserScope();
  return useLocal(engine, ['body_measurements'], () => {
    const last = engine.aggregates('body_measurement', { kind_id: { in: TAPE_MEASUREMENTS.map((k) => k.id) } }, [['at', 'desc']], { limit: 1 })[0];
    return last ? dayOfAt(last.value.at) : null;
  });
}

/** The latest readings of each series, kept live. */
export function useLatestReadings(series: readonly Series[], day: string): Map<string, Reading[]> {
  const { engine } = useUserScope();
  return useLocal(
    engine,
    ['body_measurements'],
    () =>
      new Map(
        series.map((s) => [
          seriesKey(s),
          latestReadings(engine, s, day),
        ]),
      ),
    [series.map(seriesKey).join(), day],
  );
}
