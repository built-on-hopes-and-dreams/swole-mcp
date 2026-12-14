import { useMemo, useState } from 'react';
import { router } from 'expo-router';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { exerciseSeries, perfMetric, type PerfSeries, type ResolvedUnits, type WorkoutExercise } from '@swole/shared';
import { useLocal } from '../../data/db';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { useUserScope } from '../../user/UserScope';
import { Chip } from '../../ui/Chip';
import { LineChart } from '../../ui/LineChart';
import { Medal, MEDAL_NAMES } from '../../ui/Medal';
import { TextButton } from '../../ui/TextButton';
import { Body, Display, Label } from '../../ui/Text';
import { shortDate } from '../exercises/present';
import { STATS_TABLES, workoutsWith } from '../exercises/stats';
import { useProfile } from '../profile/data';
import { lookupFacts } from './records';
import { perfValueText } from './present';

/** Sessions on the chart: the latest ones, so points stay far enough apart to tell. */
const CHART_MAX = 30;

/** Every chartable metric of the exercise, from the whole log, and the names of its workouts. */
export function usePerformanceSeries(exerciseId: string) {
  const { db, library } = useUserScope();
  const { profile } = useProfile();
  const kg = profile.bodyMassKg;
  return useLocal(
    db,
    STATS_TABLES,
    () => {
      const workouts = workoutsWith(db, exerciseId);
      // Values read in the units the exercise was last shown in (its kg/lb choice).
      const latest = workouts.reduce<(typeof workouts)[number] | null>((a, w) => (!a || w.startedAt > a.startedAt ? w : a), null);
      const display = latest?.exercises.find((e) => e.exerciseId === exerciseId)?.display ?? {};
      return { series: exerciseSeries(workouts, exerciseId, lookupFacts(library), kg), names: new Map(workouts.map((w) => [w.id, w.name])), display };
    },
    [exerciseId, kg, library],
  );
}

/**
 * An exercise's numbers over time (ADR 0024): pick a metric, see where it is now and its best,
 * a chart of the best of each session (tap a point to see that workout and open it), and the top
 * three ever with their medals.
 */
export function PerformanceStats({ exerciseId }: { exerciseId: string }) {
  const { units } = useProfile();
  const { series, names, display } = usePerformanceSeries(exerciseId);
  const [metric, setMetric] = useState(series[0]?.metric);
  const s = series.find((x) => x.metric === metric) ?? series[0];
  if (!s) return null;
  return <SeriesView key={s.metric} all={series} series={s} names={names} display={display} units={units} onMetric={setMetric} />;
}

function SeriesView({
  all,
  series: s,
  names,
  display,
  units,
  onMetric,
}: {
  all: readonly PerfSeries[];
  series: PerfSeries;
  names: ReadonlyMap<string, string>;
  display: WorkoutExercise['display'];
  units: ResolvedUnits;
  onMetric: (m: PerfSeries['metric']) => void;
}) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const d = perfMetric(s.metric)!;
  const fmt = (v: number) => perfValueText(s.metric, v, units, { display });
  // The chart shows the last CHART_MAX sessions; now, best and the top 3 cover them all.
  const shown = s.points.slice(-CHART_MAX);
  const [picked, setPicked] = useState<string | undefined>();
  const point = shown.find((p) => p.workoutId === picked);
  const ringOf = useMemo(() => {
    const color = { 1: t.colors.gold, 2: t.colors.silver, 3: t.colors.bronze } as const;
    const m = new Map<string, string>();
    // A session wears the best medal any of its sets holds in the top 3.
    for (const p of [...s.top].reverse()) m.set(p.workoutId, color[p.medal]);
    return m;
  }, [s.top, t.colors]);
  const open = (workoutId: string) => router.push({ pathname: '/workout/history/[id]', params: { id: workoutId } });

  return (
    <View style={{ gap: t.space.md }}>
      {all.length > 1 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
          {all.map((x) => (
            <Chip key={x.metric} label={perfMetric(x.metric)!.short} active={x.metric === s.metric} accessibilityState={{ selected: x.metric === s.metric }} onPress={() => onMetric(x.metric)} />
          ))}
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', gap: t.space.md }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Label>Now</Label>
          <Display size={24} numberOfLines={1} adjustsFontSizeToFit>{fmt(s.current.value)}</Display>
          <Label>{shortDate(s.current.at)}</Label>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
            <Medal rank={1} size={13} />
            <Label>Best</Label>
          </View>
          <Display size={24} tone="accent" numberOfLines={1} adjustsFontSizeToFit>{fmt(s.best.value)}</Display>
          <Label>{shortDate(s.best.at)}</Label>
        </View>
      </View>

      <View style={{ gap: t.space.xs }}>
        <Label>{`${d.label}, best of ${s.points.length > CHART_MAX ? `the last ${CHART_MAX} sessions` : 'each session'}`}</Label>
        <LineChart
          points={shown.map((p) => ({ key: p.workoutId, value: p.value, ring: ringOf.get(p.workoutId), label: `${shortDate(p.at)}, ${fmt(p.value)}` }))}
          width={width - 2 * t.space.lg}
          selected={picked}
          onSelect={setPicked}
          format={fmt}
          invert={d.better === 'lower'}
        />
        {point ? null : <Label>Tap the chart to see a session</Label>}
      </View>

      {point ? (
        <View style={{ padding: t.space.md, gap: t.space.xs, borderRadius: t.radius.sm, backgroundColor: t.colors.surface }}>
          <Label>{shortDate(point.at)}</Label>
          <Body weight="700" numberOfLines={1}>{names.get(point.workoutId) ?? 'Workout'}</Body>
          <Body style={{ fontVariant: ['tabular-nums'] }}>{`${d.label}: ${fmt(point.value)}`}</Body>
          <TextButton label="Open workout" glyph="arrow.forward" onPress={() => open(point.workoutId)} />
        </View>
      ) : null}

      <View style={{ gap: t.space.xs }}>
        <Label>Top 3</Label>
        {s.top.map((p) => (
          <TopRow
            key={`${p.workoutId}|${p.setId}`}
            medal={p.medal}
            title={fmt(p.value)}
            sub={`${shortDate(p.at)} · ${names.get(p.workoutId) ?? 'Workout'}`}
            onPress={() => open(p.workoutId)}
          />
        ))}
      </View>
    </View>
  );
}

/** One of the top three: medal, value, when and where; opens that workout. */
function TopRow({ medal, title, sub, onPress }: { medal: 1 | 2 | 3; title: string; sub: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${MEDAL_NAMES[medal]}: ${title}, ${sub}. Open workout`}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: t.space.md,
        minHeight: 48,
        borderRadius: t.radius.sm,
        backgroundColor: pressed ? t.colors.surface : 'transparent',
      })}
    >
      <Medal rank={medal} size={20} />
      <View style={{ flex: 1 }}>
        <Body weight="700" style={{ fontVariant: ['tabular-nums'] }}>{title}</Body>
        <Label numberOfLines={1}>{sub}</Label>
      </View>
      <Glyph name="arrow.forward" size={14} color={t.colors.inkMuted} />
    </Pressable>
  );
}
