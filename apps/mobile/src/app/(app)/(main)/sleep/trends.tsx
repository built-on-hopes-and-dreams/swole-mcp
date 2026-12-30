import { useMemo } from 'react';
import { View } from 'react-native';
import { sessionChanges, sleepVsPerformance, weeklySleep } from '@swole/shared';
import { useQuery } from '../../../../data/query';
import { useLifts } from '../../../../features/progress/hooks';
import { SleepAndLifts, SleepWeeks } from '../../../../features/sleep/SleepTrends';
import { nightsOf } from '../../../../features/sleep/types';
import { useHeld, useTrendRange } from '../../../../features/trends/range';
import { useTheme } from '../../../../theme/ThemeProvider';
import { Screen } from '../../../../ui/Screen';
import { Skeleton } from '../../../../ui/Skeleton';
import { useUserScope } from '../../../../user/UserScope';

/** Sleep > Trends (lifestyle 2.9): sleep over the last weeks, and how your lifts went after short and full nights. */
export default function SleepTrendsScreen() {
  const t = useTheme();
  const { engine } = useUserScope();
  const { range, rangeSwitch } = useTrendRange();
  const { from, to } = range;
  const sleep = useQuery(engine, 'list_sleep', { fromDay: from, toDay: to }).data;
  const { lifts, sessions } = useLifts();
  const shown = useHeld(useMemo(() => {
    if (!sleep) return null;
    const nights = nightsOf(sleep);
    const nightOn = new Map(nights.filter((n) => n.isMain && n.shown).map((n) => [n.day, n.metrics.totalSleepS]));
    return {
      weeks: weeklySleep(nights, sleep.days, range.weeks),
      whole: weeklySleep(nights, sleep.days, [{ from, to }])[0]!,
      perf: sleepVsPerformance(sessions.filter((s) => s.day >= from && s.day <= to), sessionChanges(lifts.map((l) => l.points)), (d) => nightOn.get(d) ?? null, sleep.needS),
      needS: sleep.needS,
    };
  }, [sleep, lifts, sessions, from, to])); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Screen title="Sleep trends">
      <View style={{ gap: t.space.lg }}>
        {rangeSwitch}
        {shown ? (
          <View style={{ gap: t.space.xl }}>
            <SleepWeeks weeks={shown.weeks} whole={shown.whole} needS={shown.needS} />
            <SleepAndLifts perf={shown.perf} needS={shown.needS} />
          </View>
        ) : (
          <Skeleton width="100%" height={t.size.skeleton.foodCard} />
        )}
      </View>
    </Screen>
  );
}
