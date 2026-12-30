import { useMemo } from 'react';
import { trendOn, weeklyDiet, type DietWeek, type SummaryDay } from '@swole/shared';
import { useQuery } from '../../data/query';
import { useUserScope } from '../../user/UserScope';
import { useBody } from '../body/hooks';
import { useHeld, type TrendRange } from '../trends/range';
import type { DietSummary } from './FoodTrends';

/** The range's food and steps by week and as a whole, live; null until read. */
export function useFoodWeeks({ from, to, days, weeks }: TrendRange): { weeks: DietWeek[]; whole: DietWeek; summary: DietSummary } | null {
  const { engine } = useUserScope();
  const summary = useQuery(engine, 'get_nutrition_summary', { fromDay: from, toDay: to, weekly: true }).data;
  const body = useBody(to, days).data;
  return useHeld(useMemo(() => {
    if (!summary || !body) return null;
    const by = (ws: typeof weeks) => weeklyDiet(summary.days as SummaryDay[], ws, trendOn(body.trend), to);
    return { weeks: by(weeks), whole: by([{ from, to }])[0]!, summary: summary as DietSummary };
  }, [summary, body, from, to])); // eslint-disable-line react-hooks/exhaustive-deps
}
