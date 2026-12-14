import { useEffect, useRef } from 'react';
import { AccessibilityInfo } from 'react-native';
import { perfMetric, type ResolvedUnits } from '@swole/shared';
import { notices } from '../../ui/notice/notices';
import { Medal } from '../../ui/Medal';
import { useUserScope } from '../../user/UserScope';
import type { MedalNews } from './live';
import { medalWords, perfValueText } from './present';

/** Notices for this workout's records share a group: a newer one replaces the last (ADR 0024). */
const GROUP = 'records';
const keyOf = (setOrSession: string) => `record:${setOrSession}`;

/** The headline of one change: the best medal, a set before a session total on a tie. */
const lead = (batch: readonly MedalNews[]) =>
  [...batch].sort((a, b) => a.medals[0]!.medal! - b.medals[0]!.medal! || (a.setId ? 0 : 1) - (b.setId ? 0 : 1))[0]!;

/**
 * While the active workout is open: a ticked set that lands in the top 3 shows one notice with its
 * medal (and its session total, when that moved up too); unticking it takes the notice away, and so
 * does ending the workout. Lives on the screen, so leaving the workout stops the news (the medals
 * still show on the rows when you come back).
 */
export function useRecordNotices(units: ResolvedUnits) {
  const { liveRecords, activeWorkout } = useUserScope();
  const unitsRef = useRef(units);
  unitsRef.current = units;
  useEffect(
    () =>
      liveRecords.listen({
        onNews: (batch) => {
          const exercises = activeWorkout.getState().workout?.exercises ?? [];
          const n = lead(batch);
          const e = exercises.find((x) => x.id === n.exerciseInstanceId);
          const top = n.medals[0]!.medal!;
          if (!e) return;
          const line = (news: MedalNews) =>
            news.medals.slice(0, 2).map((r) => `${perfMetric(r.metric)?.label ?? r.metric} ${perfValueText(r.metric, r.value, unitsRef.current, e)}`);
          const lines = [...line(n), ...batch.filter((x) => x !== n).map((x) => (x.setId ? 'another set too' : 'and a session best'))];
          const title = `${medalWords(top)}${n.setId ? '' : ' session'} · ${e.name}`;
          notices.show({
            key: keyOf(n.setId ?? `session:${n.exerciseId}`),
            group: GROUP,
            lead: <Medal rank={top} size={28} />,
            title,
            body: lines.join(' · '),
            accessibilityLabel: `${title}. ${lines.join('. ')}`,
          });
          // A notice that mounts is not reliably announced as a live region: say it once.
          AccessibilityInfo.announceForAccessibility(`${title}. ${lines.join('. ')}`);
        },
        onCleared: (id) => notices.dismiss(keyOf(id)),
        onReset: () => notices.clear(GROUP),
      }),
    [liveRecords, activeWorkout],
  );
}
