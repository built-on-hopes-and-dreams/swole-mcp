import { useMemo, useState, type ReactNode } from 'react';
import { router } from 'expo-router';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { useStore } from 'zustand';
import { compareInstants, exerciseSeries, perfMetric, type Medal as MedalRank, type PerfSeries, type ResolvedUnits, type Workout, type WorkoutExercise } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { useUserScope } from '../../user/UserScope';
import { Chip } from '../../ui/Chip';
import { LineChart } from '../../ui/LineChart';
import { Medal, MEDAL_NAMES } from '../../ui/Medal';
import { TextButton } from '../../ui/TextButton';
import { Body, Display, Label } from '../../ui/Text';
import { shortDate } from '../exercises/present';
import { LIBRARY_TABLES } from '../exercises/library';
import { useFinishedLocal } from '../workout/history';
import { workoutsWith } from '../workout/read';
import { useProfile } from '../profile/data';
import { useActiveWorkout } from '../workout/hooks';
import { chartPoints, liveSignature, withLive, type ChartSeries } from './liveSeries';
import { lookupFacts } from './records';
import { perfValueText } from './present';

/** Sessions on the chart: the latest ones, so points stay far enough apart to tell. */
const CHART_MAX = 30;

/** Every chartable metric of the exercise, from the whole log, and the names of its workouts. */
export function usePerformanceSeries(exerciseId: string) {
  const { engine, library } = useUserScope();
  const { profile } = useProfile();
  const kg = profile.bodyMassKg;
  return useFinishedLocal(
    () => {
      const workouts = workoutsWith(engine, exerciseId);
      // Values read in the units the exercise was last shown in (its kg/lb choice).
      const latest = workouts.reduce<(typeof workouts)[number] | null>((a, w) => (!a || compareInstants(w.startedAt, a.startedAt) > 0 ? w : a), null);
      const display = latest?.exercises.find((e) => e.exerciseId === exerciseId)?.display ?? {};
      return { series: exerciseSeries(workouts, exerciseId, lookupFacts(library), kg, library.counted()), names: new Map(workouts.map((w) => [w.id, w.name])), display };
    },
    [exerciseId, kg, library],
    LIBRARY_TABLES,
  );
}

/**
 * The running workout's best so far on this exercise, per metric. It reads the workout only when
 * this exercise's done sets change (`liveSignature`), so ticks on other exercises don't redraw the page.
 */
function useLiveSeries(exerciseId: string) {
  const scope = useUserScope();
  const kg = useProfile().profile.bodyMassKg;
  const sig = useStore(scope.activeWorkout, (s) => liveSignature(s.workout, exerciseId));
  return useMemo(() => {
    const w = sig ? scope.activeWorkout.getState().workout : null;
    if (!w) return { id: null, series: [] as PerfSeries[] };
    return { id: w.id, series: exerciseSeries([w as Workout], exerciseId, lookupFacts(scope.library), kg, scope.library.counted()) };
  }, [sig, kg, exerciseId, scope, scope.library.counted()]);
}

/** The running workout's medal for this metric on its live point, if it holds one right now. */
function useLiveMedal(chart: ChartSeries, exerciseId: string, workoutId: string | undefined): MedalRank | null {
  const { liveRecords } = useUserScope();
  return useStore(liveRecords, (r) => {
    const p = chart.live;
    if (!p || !r.ranks || r.workoutId !== workoutId) return null;
    const list = p.setId ? r.ranks.sets.get(p.setId) : r.ranks.sessions.get(exerciseId)?.ranks;
    return (list?.find((x) => x.metric === chart.metric)?.medal as MedalRank | null | undefined) ?? null;
  });
}

/**
 * An exercise's numbers over time (ADR 0024): pick a metric, see where it is now and its best,
 * a chart of the best of each session (tap a point to see that workout and open it), and the top
 * three ever with their medals. A workout in progress shows as a last point on a dotted line,
 * which turns solid once the workout is finished.
 */
export function PerformanceStats({ exerciseId, empty = null, onResume }: { exerciseId: string; empty?: ReactNode; onResume: () => void }) {
  const { units } = useProfile();
  const { series, names, display } = usePerformanceSeries(exerciseId);
  const live = useLiveSeries(exerciseId);
  const charts = useMemo(() => withLive(series, live.series, live.id), [series, live]);
  const [metric, setMetric] = useState(charts[0]?.metric);
  const c = charts.find((x) => x.metric === metric) ?? charts[0];
  if (!c) return <>{empty}</>;
  return <SeriesView key={c.metric} all={charts} chart={c} exerciseId={exerciseId} names={names} display={display} units={units} onMetric={setMetric} onResume={onResume} />;
}

function SeriesView({
  all,
  chart: c,
  exerciseId,
  names,
  display,
  units,
  onMetric,
  onResume,
}: {
  all: readonly ChartSeries[];
  chart: ChartSeries;
  exerciseId: string;
  names: ReadonlyMap<string, string>;
  display: WorkoutExercise['display'];
  units: ResolvedUnits;
  onMetric: (m: PerfSeries['metric']) => void;
  /** Back to the running workout (the page closes itself first). */
  onResume: () => void;
}) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const s = c.finished;
  const d = perfMetric(c.metric)!;
  const fmt = (v: number) => perfValueText(c.metric, v, units, { display });
  // The id only: the name changes on every keystroke of a rename, and only the callout shows it.
  const runningId = useActiveWorkout((x) => x.workout?.id);
  const liveMedal = useLiveMedal(c, exerciseId, runningId);
  // The chart shows the last CHART_MAX sessions, the running one last; now, best and the top 3
  // cover every finished one.
  const shown = chartPoints(c, CHART_MAX);
  const [picked, setPicked] = useState<string | undefined>();
  const hit = shown.find((x) => x.point.workoutId === picked);
  const medalColor = useMemo(() => ({ 1: t.colors.gold, 2: t.colors.silver, 3: t.colors.bronze }) as const, [t.colors]);
  const ringOf = useMemo(() => {
    const m = new Map<string, string>();
    // A session wears the best medal any of its sets holds in the top 3. A live medal is a new
    // distinct value, so the finished ones at or below it move down a place (and off at 4th).
    for (const p of [...(s?.top ?? [])].reverse()) {
      const medal = liveMedal && p.medal >= liveMedal ? p.medal + 1 : p.medal;
      if (medal <= 3) m.set(p.workoutId, medalColor[medal as MedalRank]);
    }
    return m;
  }, [s?.top, medalColor, liveMedal]);
  const open = (workoutId: string) => router.push({ pathname: '/workout/history/[id]', params: { id: workoutId } });

  return (
    <View style={{ gap: t.space.md }}>
      {all.length > 1 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
          {all.map((x) => (
            <Chip key={x.metric} label={perfMetric(x.metric)!.short} active={x.metric === c.metric} accessibilityState={{ selected: x.metric === c.metric }} onPress={() => onMetric(x.metric)} />
          ))}
        </View>
      ) : null}

      {s ? (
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
      ) : (
        <Body tone="muted">Your first marks here count once you finish this workout.</Body>
      )}

      <View style={{ gap: t.space.xs }}>
        <Label>{`${d.label}, best of ${(s?.points.length ?? 0) + (c.live ? 1 : 0) > CHART_MAX ? `the last ${CHART_MAX} sessions` : 'each session'}`}</Label>
        <LineChart
          points={shown.map(({ point: p, live }) => ({
            key: p.workoutId,
            value: p.value,
            ring: live ? (liveMedal ? medalColor[liveMedal] : undefined) : ringOf.get(p.workoutId),
            pending: live,
            label: live ? `In progress, ${fmt(p.value)}${liveMedal ? `, ${MEDAL_NAMES[liveMedal]} medal so far` : ''}` : `${shortDate(p.at)}, ${fmt(p.value)}${ringOf.has(p.workoutId) ? ', medal' : ''}`,
          }))}
          width={width - 2 * t.space.lg}
          selected={picked}
          onSelect={setPicked}
          format={fmt}
          invert={d.better === 'lower'}
        />
        {c.live ? <Label>Dotted: the workout you're doing now. It turns solid when you finish.</Label> : null}
        {hit ? null : <Label>Tap the chart to see a session</Label>}
      </View>

      {hit?.live ? (
        <View style={{ padding: t.space.md, gap: t.space.xs, borderRadius: t.radius.sm, backgroundColor: t.colors.surface }}>
          <Label>In progress</Label>
          <RunningName />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
            {liveMedal ? <Medal rank={liveMedal} size={14} /> : null}
            <Body style={{ fontVariant: ['tabular-nums'] }}>{`${d.label}: ${fmt(hit.point.value)}`}</Body>
          </View>
          <TextButton label="Back to workout" glyph="arrow.forward" onPress={onResume} />
        </View>
      ) : hit ? (
        <View style={{ padding: t.space.md, gap: t.space.xs, borderRadius: t.radius.sm, backgroundColor: t.colors.surface }}>
          <Label>{shortDate(hit.point.at)}</Label>
          <Body weight="700" numberOfLines={1}>{names.get(hit.point.workoutId) ?? 'Workout'}</Body>
          <Body style={{ fontVariant: ['tabular-nums'] }}>{`${d.label}: ${fmt(hit.point.value)}`}</Body>
          <TextButton label="Open workout" glyph="arrow.forward" onPress={() => open(hit.point.workoutId)} />
        </View>
      ) : null}

      {s ? (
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
      ) : null}
    </View>
  );
}

/** The running workout's name, read here alone so a rename redraws only this line. */
function RunningName() {
  const name = useActiveWorkout((x) => x.workout?.name.trim() ?? '');
  return <Body weight="700" numberOfLines={1}>{name || 'This workout'}</Body>;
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
        backgroundColor: pressed ? t.colors.raised : 'transparent',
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
