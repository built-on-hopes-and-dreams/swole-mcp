import { useMemo } from 'react';
import { Link, router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useProfile } from '../../../../features/profile/data';
import { useExerciseFacts } from '../../../../features/exercises/catalog';
import { useActiveWorkout } from '../../../../features/workout/hooks';
import { workoutStats } from '../../../../features/workout/format';
import { WorkoutList } from '../../../../features/workout/WorkoutList';
import { useOutboxStatus, useWorkoutHistory } from '../../../../features/workout/history';
import { useTheme } from '../../../../theme/ThemeProvider';
import { Avatar } from '../../../../ui/Avatar';
import { PrimaryButton } from '../../../../ui/Button';
import { Masthead } from '../../../../ui/Masthead';
import { Screen } from '../../../../ui/Screen';
import { TextButton } from '../../../../ui/TextButton';
import { StatStrip } from '../../../../ui/StatStrip';
import { Body, Display, Label } from '../../../../ui/Text';

const WEEK_MS = 7 * 24 * 3600 * 1000;

/** Home: one focal action (start or resume), this week at a glance, recent sessions. */
export default function Dashboard() {
  const t = useTheme();
  const { profile, units } = useProfile();
  const active = useActiveWorkout((s) => s.workout);
  const history = useWorkoutHistory(30);
  const sync = useOutboxStatus();
  const facts = useExerciseFacts();

  const week = useMemo(() => {
    const since = Date.now() - WEEK_MS;
    const recent = history.filter((w) => Date.parse(w.startedAt) >= since);
    const stats = workoutStats({ exercises: recent.flatMap((w) => w.exercises) }, { facts, bodyMassKg: profile.bodyMassKg }, units);
    return [
      { label: 'Workouts', value: String(recent.length) },
      { label: 'Sets', value: stats.sets.text },
      { label: 'Volume', value: stats.volume.text },
    ];
  }, [history, facts, profile.bodyMassKg, units]);

  return (
    <Screen>
      <Masthead
        right={
          <Link href="/profile" asChild>
            <Pressable accessibilityRole="button" accessibilityLabel="Your profile" hitSlop={8}>
              <Avatar uri={profile.avatarUrl} size={36} />
            </Pressable>
          </Link>
        }
      />
      <View style={{ marginTop: t.space.xl, gap: t.space.sm }}>
        <Label>{greeting()}</Label>
        <Display size={32} numberOfLines={2}>{profile.displayName}</Display>
      </View>

      <View style={{ marginTop: t.space.xl }}>
        {active ? (
          <PrimaryButton label="Resume workout" onPress={() => router.push('/workout/active')} />
        ) : (
          <PrimaryButton label="Start workout" onPress={() => router.push('/workout/start')} />
        )}
      </View>

      <View style={{ marginTop: t.space.xl, gap: t.space.sm }}>
        <Label>Last 7 days</Label>
        <StatStrip stats={week} />
      </View>

      <View style={{ marginTop: t.space.xl, gap: t.space.sm, paddingBottom: active ? 80 : 0 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Label>Recent</Label>
          {history.length > 8 ? <TextButton label="All workouts" onPress={() => router.push('/library/workouts')} /> : null}
          {sync.pending > 0 ? <Label>{sync.pending} waiting to sync</Label> : null}
        </View>
        {history.length === 0 ? (
          <Body tone="muted">Nothing logged yet. Your finished workouts land here.</Body>
        ) : (
          <WorkoutList workouts={history.slice(0, 8)} />
        )}
      </View>
    </Screen>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Late one' : h < 12 ? 'Morning' : h < 18 ? 'Afternoon' : 'Evening';
}
