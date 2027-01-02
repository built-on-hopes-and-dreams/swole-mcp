import { router } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { View } from 'react-native';
import { muscleStrength, weeklyTraining } from '@swole/shared';
import { dayOfAt } from '../../../../features/body/format';
import { useHideNumbers } from '../../../../features/diet/hooks';
import { useStatBasis } from '../../../../features/exercises/catalog';
import { LIBRARY_TABLES } from '../../../../features/exercises/library';
import { AgentAdding } from '../../../../features/live/AgentAdding';
import { useProfile } from '../../../../features/profile/data';
import { useLifts } from '../../../../features/progress/hooks';
import { liftView } from '../../../../features/progress/lifts';
import { MuscleTrends } from '../../../../features/progress/MuscleTrends';
import { Strength, TrainingWeeks } from '../../../../features/progress/Training';
import { LONG_RANGE, useTrendRange } from '../../../../features/trends/range';
import { WorkoutList } from '../../../../features/workout/WorkoutList';
import { useFinishedLocal, useWorkoutCount, useWorkoutHistory } from '../../../../features/workout/history';
import { statContextOf } from '../../../../features/workout/format';
import { finishedWorkouts } from '../../../../features/workout/read';
import { useTheme } from '../../../../theme/ThemeProvider';
import { SectionTitle } from '../../../../ui/SectionTitle';
import { TabScreen } from '../../../../ui/TabScreen';
import { Body } from '../../../../ui/Text';
import { TextButton } from '../../../../ui/TextButton';
import { useUserScope } from '../../../../user/UserScope';

/** How many finished workouts show before See all. */
const LATEST = 3;

/**
 * How your training is going (ADR 0093), over four or twelve weeks: the weeks themselves, how strong your lifts are,
 * which muscles' lifts go up or down, and your latest workouts. Food, sleep, body and steps have their trends on their own pages in
 * Lifestyle. Everything reads the local store live, so what an agent logs through MCP shows as soon as it syncs.
 */
export default function Progress() {
  return (
    <TabScreen tab="progress">
      <ProgressContent />
    </TabScreen>
  );
}

function ProgressContent() {
  const t = useTheme();
  const count = useWorkoutCount();
  return (
    <View style={{ gap: t.space.xl }}>
      <AgentAdding root="workouts" thing="a workout" />
      {count ? (
        <>
          <Weeks />
          <Latest count={count} />
        </>
      ) : (
        <Body tone="muted">Your first finished workout starts this page.</Body>
      )}
    </View>
  );
}

/** The range's training. */
function Weeks() {
  const t = useTheme();
  const { engine, library } = useUserScope();
  const { units, profile } = useProfile();
  const hide = useHideNumbers();
  const basis = useStatBasis();
  // Four weeks are seldom enough to tell whether strength moved (ADR 0122).
  const { range, rangeSwitch } = useTrendRange(LONG_RANGE);
  const { from, to, weeks } = range;
  const { lifts } = useLifts();
  const sessions = useFinishedLocal(() => finishedWorkouts(engine, { day: { gte: from, lte: to } }).map((w) => ({ day: dayOfAt(w.startedAt), workout: w })), [from, to], LIBRARY_TABLES);
  const training = useMemo(() => {
    const ctx = statContextOf(basis, profile.bodyMassKg);
    return { weeks: weeklyTraining(sessions, weeks, ctx), strength: muscleStrength(sessions, ctx, range) };
  }, [sessions, basis, profile.bodyMassKg, to, weeks.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const liftOf = useCallback(
    (id: string) => liftView(id, sessions.flatMap(({ workout: w }) => (w.exercises.some((e) => e.exerciseId === id) ? [w] : [])), library, profile.bodyMassKg),
    [sessions, library, profile.bodyMassKg],
  );
  const openLift = (id: string) => router.push({ pathname: '/progress/lift', params: { id, days: range.days } });
  return (
    <View style={{ gap: t.space.xl }}>
      <View style={{ gap: t.space.md }}>
        {rangeSwitch}
        <TrainingWeeks weeks={training.weeks} units={units} />
      </View>
      <Strength
        lifts={lifts}
        weeks={weeks}
        units={units}
        hide={hide}
        onOpen={openLift}
        onChoose={() => router.push('/progress/lifts')}
      />
      {sessions.length ? <MuscleTrends strength={training.strength} days={range.days} units={units} liftOf={liftOf} onOpen={openLift} /> : null}
    </View>
  );
}

/** The newest workouts, and the way to all of them. */
function Latest({ count }: { count: number }) {
  const t = useTheme();
  const latest = useWorkoutHistory(LATEST);
  return (
    <View style={{ gap: t.space.md }}>
      <SectionTitle title="Workouts" action={count > LATEST ? <TextButton label={`See all ${count}`} accessibilityLabel={`See all ${count} workouts`} onPress={() => router.push('/progress/workouts')} /> : undefined} />
      <WorkoutList workouts={latest} />
    </View>
  );
}
