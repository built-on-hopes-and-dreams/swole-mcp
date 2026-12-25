import { useMemo } from 'react';
import { Link, router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useProfile } from '../../../../features/profile/data';
import { useNextRoutineWorkouts } from '../../../../features/routines/hooks';
import { dayLabel, templateName } from '../../../../features/routines/format';
import { useStartRoutineWorkout } from '../../../../features/routines/useStart';
import { useTemplates } from '../../../../features/templates/hooks';
import { useRunningWorkout } from '../../../../features/workout/hooks';
import { TrainingCard } from '../../../../features/workout/TrainingCard';
import { useTrainingWindow } from '../../../../features/workout/useTrainingWindow';
import { MusclesTrained } from '../../../../features/muscles/MusclesTrained';
import { TrainingCalendar } from '../../../../features/calendar/TrainingCalendar';
import { CouldntSync, WaitingOnSync } from '../../../../features/sync/CouldntSync';
import { useClockValue } from '../../../../lib/useNow';
import { useTheme } from '../../../../theme/ThemeProvider';
import { Avatar } from '../../../../ui/Avatar';
import { PrimaryButton } from '../../../../ui/Button';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { PageTitle } from '../../../../ui/PageTitle';
import { SectionTitle } from '../../../../ui/SectionTitle';
import { TabScreen } from '../../../../ui/TabScreen';
import { TextButton } from '../../../../ui/TextButton';
import { Label } from '../../../../ui/Text';
import { AgentRow } from '../../../../features/live/AgentRow';
import { AgentAdding } from '../../../../features/live/AgentAdding';
import { useLiveAdding } from '../../../../data/useMarks';
import { useUserScope } from '../../../../user/UserScope';

/**
 * Home: a greeting with your name, one focal action (resume, today's routine workout, or start), what routines have next,
 * the last 7, 14 or 30 days in numbers, the month of training as a calendar (ADR 0041), and the muscles
 * trained in those days on the 3D body, with the balance between them under it (ADR 0067).
 */
export default function Dashboard() {
  const { profile } = useProfile();
  const greeting = useClockValue(QUARTER_MS, (now) => greetingAt(new Date(now).getHours()));
  const name = profile.displayName?.trim();
  return (
    <TabScreen
      tab="index"
      top={
        <PageTitle
          kicker={name ? greeting : undefined}
          title={name || greeting}
          action={
            <Link href="/profile" asChild>
              <Pressable accessibilityRole="button" accessibilityLabel="Your profile" hitSlop={8}>
                <Avatar uri={profile.avatarUrl} size={40} />
              </Pressable>
            </Link>
          }
        />
      }
    >
      <Home />
    </TabScreen>
  );
}

/** The hour turns on a quarter somewhere: India is half an hour off, Nepal three quarters. */
const QUARTER_MS = 900_000;

/** By the phone's own clock. */
const greetingAt = (hour: number) => (hour < 5 || hour >= 17 ? 'Good evening' : hour < 12 ? 'Good morning' : 'Good afternoon');

/** Everything under the greeting. */
function Home() {
  const t = useTheme();
  const { units } = useProfile();
  const active = useRunningWorkout();
  const { days, setDays, window } = useTrainingWindow();
  const planned = useNextRoutineWorkouts();
  const templates = useTemplates();
  const names = useMemo(() => new Map(templates.map((r) => [r.template.id, r.template.name])), [templates]);
  const startPlanned = useStartRoutineWorkout();
  // Today's first routine workout takes the focal button; the rest are listed under it.
  const focal = active ? null : (planned.find((p) => p.status === 'due' && names.has(p.templateId)) ?? null);
  const listed = planned.filter((p) => p !== focal);
  // A routine an agent is making shows here before it has a day to list.
  const addingRoutines = useLiveAdding(useUserScope().marks, 'routines');

  return (
    <>
      <View>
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
          <SectionTitle title="Routines" />
          <AgentAdding root="routines" thing="a routine" />
          <NavList>
            {listed.slice(0, 3).map((p) => (
              <AgentRow key={`${p.routine.id}-${p.occurrence}`} root="routines" id={p.routine.id}>
                <NavRow
                  detail={`${p.routine.name} · ${dayLabel(p.date)}`}
                  title={templateName(names, p.templateId)}
                  onPress={() => router.push({ pathname: '/routine/[id]', params: { id: p.routine.id } })}
                />
              </AgentRow>
            ))}
          </NavList>
        </View>
      ) : null}

      <View style={{ marginTop: t.space.lg }}>
        <TrainingCard days={days} onDays={setDays} window={window} units={units} />
      </View>

      <View style={{ marginTop: t.space.xl }}>
        <TrainingCalendar />
        <View style={{ marginTop: t.space.xl }}>
          <MusclesTrained days={days} work={window.work} />
        </View>
        <WaitingOnSync style={{ marginTop: t.space.xl }} />
        <CouldntSync style={{ marginTop: t.space.xl }} />
      </View>
    </>
  );
}
