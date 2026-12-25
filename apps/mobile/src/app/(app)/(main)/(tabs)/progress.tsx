import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { SLEEP, addDays, sessionChanges, sleepVsPerformance, trainingFocus, trendOn, weeklyDiet, weeklySleep, weeklyTraining, weeksEnding, type StatContext, type SummaryDay, type Workout } from '@swole/shared';
import { useQuery } from '../../../../data/query';
import { quiet } from '../../../../features/diet/actions';
import { useToday } from '../../../../features/diet/days';
import { useDietUnits, useHideNumbers, useLifestyleSettings } from '../../../../features/diet/hooks';
import { useBody, useCycleDays, usePhaseStart } from '../../../../features/body/hooks';
import { LIBRARY_TABLES } from '../../../../features/exercises/library';
import { usePhotos } from '../../../../features/photos/hooks';
import { useProfile } from '../../../../features/profile/data';
import { useChosenLifts } from '../../../../features/progress/hooks';
import { PROGRESS_RANGES, liftsOf } from '../../../../features/progress/lifts';
import { BodyProgress, DietProgress, SleepProgress, TogetherProgress, TrainingProgress, type DietSummary } from '../../../../features/progress/sections';
import { nightsOf } from '../../../../features/sleep/types';
import { useFinishedLocal } from '../../../../features/workout/history';
import { finishedWorkouts } from '../../../../features/workout/read';
import { useStatBasis } from '../../../../features/exercises/catalog';
import { dayOfAt } from '../../../../features/body/format';
import { useUserScope } from '../../../../user/UserScope';
import { Chip } from '../../../../ui/Chip';
import { Skeleton } from '../../../../ui/Skeleton';
import { AgentAdding } from '../../../../features/live/AgentAdding';
import { AgentRow } from '../../../../features/live/AgentRow';
import { Shelf, useShelfWidths } from '../../../../features/library/Shelf';
import { WorkoutTile } from '../../../../features/library/tiles';
import { useWorkoutCount, useWorkoutHistory } from '../../../../features/workout/history';
import { useTheme } from '../../../../theme/ThemeProvider';
import { Screen } from '../../../../ui/Screen';
import { TabHeader } from '../../../../ui/TabHeader';
import { TabBody } from '../../../../ui/TabSkeleton';
import { Body } from '../../../../ui/Text';

/** How many finished workouts the shelf shows before See all. */
const WORKOUT_SHELF = 10;

/**
 * Where your training is heading (ADR 0045). Your finished workouts lead it, on a shelf like the
 * Library's: newest first, each card opens that workout, See all lists every one. Under it, over four
 * or twelve weeks (lifestyle 2.9): Training (the workouts' analysis), Body, Diet, Sleep and Together. Everything reads the local store
 * through live reads, so what an agent logs or changes through MCP shows as soon as it syncs.
 */
export default function Progress() {
  return (
    <Screen>
      <TabHeader title="Progress" sub="Where your training is heading." />
      <TabBody tab="progress">
        <ProgressContent />
      </TabBody>
    </Screen>
  );
}

function ProgressContent() {
  const t = useTheme();
  const w = useShelfWidths();
  const workouts = useWorkoutHistory(WORKOUT_SHELF);
  const count = useWorkoutCount();
  return (
    <View style={{ gap: t.space.xl }}>
      <Shelf
        glyph="calendar"
        title="Workouts"
        count={count ? `${count} finished · newest first` : 'Finished workouts land here'}
        onSeeAll={() => router.push('/progress/workouts')}
        adding={<AgentAdding root="workouts" thing="a workout" />}
      >
        {workouts.length === 0 ? (
          <Body tone="muted" style={{ width: w.wide }}>
            Nothing logged yet. Finish a workout and it shows here.
          </Body>
        ) : (
          workouts.map((wk) => (
            <AgentRow key={wk.id} root="workouts" id={wk.id} style={{ flexDirection: 'row' }} radius={t.radius.md}>
              <WorkoutTile workout={wk} width={w.wide} onPress={() => router.push({ pathname: '/workout/history/[id]', params: { id: wk.id } })} />
            </AgentRow>
          ))
        )}
      </Shelf>
      <LifestyleProgress />
    </View>
  );
}

/** Body, Diet, Sleep and Together over the chosen range, ending today. */
function LifestyleProgress() {
  const t = useTheme();
  const { engine, library } = useUserScope();
  const { units } = useProfile();
  const diet = useDietUnits();
  const hide = useHideNumbers();
  const settings = useLifestyleSettings();
  const { width } = useWindowDimensions();
  const chartW = width - t.space.lg * 2;
  const day = useToday();
  const [range, setRange] = useState<number>(PROGRESS_RANGES[0].days);
  const from = addDays(day, -(range - 1));
  const body = useBody(day, range).data;
  const cycle = useCycleDays(from, day);
  const phase = usePhaseStart(day);
  const summary = useQuery(engine, 'get_nutrition_summary', { fromDay: from, toDay: day, weekly: true }).data;
  const sleep = useQuery(engine, 'list_sleep', { fromDay: from, toDay: day }).data;
  const photos = usePhotos();
  const chosen = useChosenLifts();
  const together = useFinishedLocal(() => liftsOf(engine, library, chosen), [chosen.join(','), library], LIBRARY_TABLES);
  const basis = useStatBasis();
  // The range's finished workouts, live: one an agent adds or edits through MCP shows as it syncs.
  const training = useFinishedLocal(
    () => finishedWorkouts(engine, { day: { gte: from, lte: day } }).map((w) => ({ day: dayOfAt(w.startedAt), workout: w })),
    [from, day],
    LIBRARY_TABLES,
  );
  const figures = useMemo(() => {
    if (!body || !summary || !sleep) return null;
    const weeks = weeksEnding(day, range / 7);
    const nights = nightsOf(sleep);
    const nightOn = (d: string) => nights.find((n) => n.isMain && n.shown && n.day === d)?.metrics.totalSleepS ?? null;
    const sessions = together.sessions.filter((s) => s.day >= from && s.day <= day);
    const ctx = (w: Workout): StatContext => ({ ...basis, bodyMassKg: w.bodyMassKg });
    return {
      training: weeklyTraining(training, weeks, ctx),
      focus: trainingFocus(training, ctx),
      diet: weeklyDiet(summary.days as SummaryDay[], weeks, trendOn(body.trend)),
      sleep: weeklySleep(nights, sleep.days, weeks),
      perf: sleepVsPerformance(sessions, sessionChanges(together.lifts.map((l) => l.points)), nightOn, sleep.needS),
    };
  }, [body, summary, sleep, together, training, basis, day, from, range]);
  const photoDays = [...new Set(photos.filter((p) => p.day >= from && p.day <= day).map((p) => p.day))];
  return (
    <View style={{ gap: t.space.xl }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel="Range">
        {PROGRESS_RANGES.map((r) => (
          <Chip key={r.days} label={r.label} active={range === r.days} onPress={() => setRange(r.days)} />
        ))}
      </View>
      {body && settings && summary && sleep && figures ? (
        <>
          <TrainingProgress weeks={figures.training} focus={figures.focus} units={units} width={chartW} />
          <BodyProgress
            body={body}
            units={units}
            hide={hide}
            width={chartW}
            from={from}
            to={day}
            cycleDays={cycle.map((c) => c.day)}
            phase={phase}
            rateWindow={settings.rateWindowDays}
            onRateWindow={(d) => void quiet(engine, 'update_lifestyle_settings', { rateWindowDays: d })}
            tracked={settings.trackedMeasurements}
            photoDays={photoDays}
            onPhotos={() => router.push('/body/photos')}
          />
          <DietProgress weeks={figures.diet} summary={summary as DietSummary} units={diet} hide={hide} width={chartW} stepTarget={settings.stepTarget} />
          <SleepProgress weeks={figures.sleep} needS={sleep.needS} width={chartW} />
          <TogetherProgress
            lifts={together.lifts}
            trend={body.trend}
            units={units}
            hide={hide}
            width={chartW}
            from={from}
            to={day}
            perf={figures.perf}
            needS={sleep.needS}
            minEach={SLEEP.compareMinEach}
            onPick={() => router.push('/progress/lifts')}
          />
        </>
      ) : (
        <Skeleton width="100%" height={t.size.chart * 2} />
      )}
    </View>
  );
}
