/**
 * Sleep over weeks (lifestyle 2.9, S-3, S-6): each figure is list_sleep's or the shared weekly functions' over it.
 */
import { memo } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import type { SleepPerformance, SleepWeek } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Card } from '../../ui/Card';
import { useCardWidth } from '../../ui/page';
import { ScatterChart } from '../../ui/ScatterChart';
import { SectionTitle } from '../../ui/SectionTitle';
import { Body, Label } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { WeeksCard, type WeekMetric } from '../trends/WeeksCard';
import { durationText } from './format';

const pct = (f: number) => `${Math.round(f * 100)}%`;
const minutes = (m: number) => `±${Math.round(m)} min`;
const signedPct = (f: number) => `${f > 0 ? '+' : f < 0 ? '−' : ''}${Math.abs(Math.round(f * 1000) / 10)}%`;

/** Sleep a day against the need, efficiency, how steady the nights are, and HRV once a device records it. `whole`: the range as one week. */
export const SleepWeeks = memo(function SleepWeeks({ weeks, whole, needS }: { weeks: readonly SleepWeek[]; whole: SleepWeek; needS: number | null }) {
  if (whole.totalSleepS == null) return <Body tone="muted">No sleep in these weeks</Body>;
  const metric = (label: string, pick: (w: SleepWeek) => number | null, format: (v: number) => string, none: string, more: Partial<WeekMetric> = {}): WeekMetric => {
    const v = pick(whole);
    return { label, value: v == null ? '—' : format(v), weeks: weeks.map(pick), format, none, ...more };
  };
  return (
    <WeeksCard
      weeks={weeks}
      metrics={[
        metric('Sleep a day', (w) => w.totalSleepS, durationText, 'No sleep logged', needS ? { marks: weeks.map(() => [needS]), legend: `Line: your need, ${durationText(needS)}` } : {}),
        metric('Efficiency', (w) => w.efficiency, pct, 'Not measured', { about: 'The share of your time in bed that you slept.' }),
        metric('Steadiness', (w) => w.midpointSdMin, minutes, 'Needs two nights', { about: 'How much the middle of your sleep moves from night to night. Lower is steadier.' }),
        metric('HRV', (w) => w.hrvMs, (ms) => `${Math.round(ms)} ms`, 'Not measured', { about: 'Heart rate variability overnight (RMSSD), from your watch or ring.' }),
      ]}
    />
  );
});

/**
 * Each session's change in the lifts followed against the night before (S-6), as a scatter with counts; short nights
 * are compared with the rest only once each side has enough sessions.
 */
export const SleepAndLifts = memo(function SleepAndLifts({ perf, needS }: { perf: SleepPerformance; needS: number | null }) {
  const t = useTheme();
  const width = useCardWidth();
  if (!perf.points.length) return null;
  const c = perf.comparison;
  const n = perf.points.length;
  return (
    <View style={{ gap: t.space.md }}>
      <SectionTitle title="Sleep and strength" detail={`${n} ${n === 1 ? 'session' : 'sessions'} with sleep the night before`} about="Each dot is a workout: across, how long you slept the night before; up, how your lifts did against their last time. The lifts are the ones under Strength in Progress." />
      <Card gap="md">
        <ScatterChart
          width={width}
          points={perf.points.map((p) => ({ key: p.workoutId, x: p.nightS, y: p.change }))}
          xRef={needS}
          yRef={0}
          formatX={durationText}
          formatY={signedPct}
          summary={`${n} ${n === 1 ? 'session' : 'sessions'}, each the change in your lifts against their last time, by the sleep of the night before`}
        />
        {c ? (
          <Body>{`After short nights ${signedPct(c.short.mean)} on average (${c.short.n} sessions), after the rest ${signedPct(c.rested.mean)} (${c.rested.n}). A pattern, not proof.`}</Body>
        ) : needS == null ? (
          <TextButton label="Set your sleep need to compare short nights" onPress={() => router.push('/profile/lifestyle')} />
        ) : (
          <Label>Short nights are compared with the rest after a few more sessions.</Label>
        )}
      </Card>
    </View>
  );
});
