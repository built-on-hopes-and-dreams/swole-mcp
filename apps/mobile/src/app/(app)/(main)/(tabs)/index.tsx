import { useMemo } from 'react';
import { Link, router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useProfile } from '../../../../features/profile/data';
import { useExerciseFacts } from '../../../../features/exercises/catalog';
import { useNextRoutineWorkouts } from '../../../../features/routines/hooks';
import { dayLabel, templateName } from '../../../../features/routines/format';
import { useStartRoutineWorkout } from '../../../../features/routines/useStart';
import { useTemplates } from '../../../../features/templates/hooks';
import { useRunningWorkout } from '../../../../features/workout/hooks';
import { workoutStats } from '../../../../features/workout/format';
import { WorkoutList } from '../../../../features/workout/WorkoutList';
import { useOutboxStatus, useWorkoutHistory } from '../../../../features/workout/history';
import { useTheme } from '../../../../theme/ThemeProvider';
import { Avatar } from '../../../../ui/Avatar';
import { PrimaryButton } from '../../../../ui/Button';
import { Masthead } from '../../../../ui/Masthead';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { Screen } from '../../../../ui/Screen';
import { TextButton } from '../../../../ui/TextButton';
import { StatStrip } from '../../../../ui/StatStrip';
import { Body, Display, Kicker, Label } from '../../../../ui/Text';
import { AgentRow } from '../../../../features/live/AgentRow';
import { AgentAdding } from '../../../../features/live/AgentAdding';
import { useAgentAdding } from '../../../../data/useAgentEdits';
import { useUserScope } from '../../../../user/UserScope';

const WEEK_MS = 7 * 24 * 3600 * 1000;

/**
 * Home: one focal action (resume, today's routine workout, or start), what routines have next,
 * this week at a glance, recent sessions.
 */
export default function Dashboard() {
  const t = useTheme();
  const { profile, units } = useProfile();
  const active = useRunningWorkout();
  const history = useWorkoutHistory(30);
  const sync = useOutboxStatus();
  const facts = useExerciseFacts();
  const planned = useNextRoutineWorkouts();
  const templates = useTemplates();
  const names = useMemo(() => new Map(templates.map((r) => [r.template.id, r.template.name])), [templates]);
  const startPlanned = useStartRoutineWorkout();
  // Today's first routine workout takes the focal button; the rest are listed under it.
  const focal = active ? null : (planned.find((p) => p.status === 'due' && names.has(p.templateId)) ?? null);
  const listed = planned.filter((p) => p !== focal);
  // A routine an agent is making shows here before it has a day to list.
  const addingRoutines = useAgentAdding(useUserScope().agentEdits, 'routine');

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
        <Kicker>{greeting()}</Kicker>
        <Display size={32} numberOfLines={2}>{profile.displayName}</Display>
      </View>

      <View style={{ marginTop: t.space.xl }}>
        {active ? (
          <PrimaryButton label="Resume workout" onPress={() => router.push('/workout/active')} />
        ) : focal ? (
          <View style={{ gap: t.space.sm }}>
            <Label>{`Today · ${focal.routine.name}`}</Label>
            <PrimaryButton
              label={`Start ${templateName(names, focal.templateId)}`}
              onPress={() => startPlanned({ routineId: focal.routine.id, occurrence: focal.occurrence, templateId: focal.templateId })}
            />
            <View style={{ alignSelf: 'flex-start' }}>
              <TextButton label="Something else" onPress={() => router.push('/workout/start')} />
            </View>
          </View>
        ) : (
          <PrimaryButton label="Start workout" onPress={() => router.push('/workout/start')} />
        )}
      </View>

      {listed.length > 0 || addingRoutines.length > 0 ? (
        <View style={{ marginTop: t.space.xl, gap: t.space.sm }}>
          <Label>Routines</Label>
          <AgentAdding entity="routine" thing="a routine" />
          <NavList>
            {listed.slice(0, 3).map((p) => (
              <AgentRow key={`${p.routine.id}-${p.occurrence}`} entity="routine" id={p.routine.id}>
                <NavRow
                  label={`${p.routine.name} · ${dayLabel(p.date)}`}
                  value={templateName(names, p.templateId)}
                  onPress={() => router.push({ pathname: '/routine/[id]', params: { id: p.routine.id } })}
                />
              </AgentRow>
            ))}
          </NavList>
        </View>
      ) : null}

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
        <AgentAdding entity="workout" thing="a workout" />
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
