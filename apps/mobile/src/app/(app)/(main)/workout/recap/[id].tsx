import type { ReactNode } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { formatSI, muscleSlugLabel, muscleStimulus, setVolumeKg, type Workout } from '@swole/shared';
import { useExerciseFacts } from '../../../../../features/exercises/catalog';
import { useProfile } from '../../../../../features/profile/data';
import { durationOf, headlineOf, supportingStats, unitFor, workoutStats } from '../../../../../features/workout/format';
import { useActiveWorkout } from '../../../../../features/workout/hooks';
import { useWorkout } from '../../../../../features/workout/history';
import { MuscleSummary } from '../../../../../features/workout/MuscleSummary';
import { TemplateOffer } from '../../../../../features/templates/TemplateOffer';
import { TextButton } from '../../../../../ui/TextButton';
import { RecordList, prCount } from '../../../../../features/performance/RecordList';
import { Medal } from '../../../../../ui/Medal';
import { bestMedal } from '@swole/shared';
import { useTheme } from '../../../../../theme/ThemeProvider';
import { useUserScope } from '../../../../../user/UserScope';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAgentEditView } from '../../../../../data/useAgentEdits';
import { AgentEditScope, LiveMark } from '../../../../../ui/AgentEdit';
import { PrimaryButton } from '../../../../../ui/Button';
import { Masthead } from '../../../../../ui/Masthead';
import { Screen } from '../../../../../ui/Screen';
import { StatStrip } from '../../../../../ui/StatStrip';
import { Body, Display, Label } from '../../../../../ui/Text';

import { WorkoutSharing, useShareComposer } from '../../../../../features/social/WorkoutSharing';
/**
 * After a workout: a short "wrapped" of the session, cards dropping in one by one, then what to do
 * with its plan (update the template, or keep a blank workout as one). Every set of it is on the
 * workout's own page (workout/history/[id]).
 */
export default function Recap() {
  const t = useTheme();
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const w = useWorkout(id);
  const { profile, units } = useProfile();
  const facts = useExerciseFacts();
  const lastPlan = useActiveWorkout((s) => s.lastPlan);
  const share = useShareComposer(w);
  const { agentEdits } = useUserScope();
  const insets = useSafeAreaInsets();
  const agent = useAgentEditView(agentEdits, 'workout', id);

  if (!w) {
    return (
      <Screen footer={<PrimaryButton label="Home" onPress={() => router.dismissTo('/')} />}>
        <Masthead />
        <Display size={28} style={{ marginTop: t.space.xl }}>Workout not found</Display>
      </Screen>
    );
  }

  // The weigh-in saved with the workout, if any: old workouts keep the numbers they had.
  const ctx = { facts, bodyMassKg: w.bodyMassKg ?? profile.bodyMassKg };
  const stats = workoutStats(w, ctx, units);
  const top = Object.entries(muscleStimulus(w, ctx)).sort((a, b) => b[1] - a[1])[0];
  const best = bestSet(w, ctx);
  const head = headlineOf(stats);
  const isFresh = fresh === '1';
  // The plan as it was in the workout (skipped sets too): only right after finishing. Once an agent
  // has changed the saved workout (another version), the offer works from what it saved.
  const plan = isFresh && lastPlan?.id === w.id ? (lastPlan.updatedAt === w.updatedAt ? lastPlan : w) : null;

  let i = 0;
  const card = (children: ReactNode) => (
    <Animated.View
      entering={isFresh ? FadeInDown.delay(150 + 140 * i++).duration(380) : undefined}
      style={{ borderTopWidth: 1, borderColor: t.colors.line, paddingVertical: t.space.lg, gap: t.space.xs }}
    >
      {children}
    </Animated.View>
  );

  return (
    <AgentEditScope editing={agent.editing} shown={agent.shown} what="workout" inset={insets.top} style={{ flex: 1 }}>
      <Screen
        footer={
            <PrimaryButton label={isFresh ? 'Continue' : 'Home'} onPress={() => router.dismissTo('/')} />
        }
      >
        <Masthead right={isFresh ? 'Saved' : shortDate(w.startedAt)} />
        <LiveMark path="name" style={{ marginTop: t.space.xl, marginBottom: t.space.lg, gap: t.space.sm }}>
          <Label tone="accent">{isFresh ? 'Workout done' : 'Workout'}</Label>
          <Display size={32} numberOfLines={2}>{w.name}</Display>
        </LiveMark>

        {/* The one thing here that asks something: first, never under the Continue button. */}
        {plan ? <TemplateOffer workout={w} plan={plan} waitFor={agent.editing} wrap={card} /> : null}

        {card(
          <LiveMark path={['startedAt', 'endedAt']} style={{ gap: t.space.xs }}>
            <Label>Time under the bar</Label>
            <Display size={32} style={{ fontVariant: ['tabular-nums'] }}>{durationOf(w)}</Display>
          </LiveMark>,
        )}
        {card(
          <LiveMark path={['exercises', 'bodyMassKg']} style={{ gap: t.space.xs }}>
            <Label>{head.label}</Label>
            <Display size={32} tone="accent">{head.text}</Display>
          </LiveMark>,
        )}
        {card(
          <LiveMark path={['exercises', 'bodyMassKg']}>
            <StatStrip stats={supportingStats(stats)} />
          </LiveMark>,
        )}
        {w.records.length
          ? card(
              <LiveMark path="records" style={{ gap: t.space.xs }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
                  <Medal rank={bestMedal(w.records)!} size={18} />
                  <Label>{prCount(w)}</Label>
                </View>
                <RecordList workout={w} units={units} limit={5} onOpen={(id) => router.push({ pathname: '/exercise/[id]', params: { id } })} />
              </LiveMark>,
            )
          : null}
        {best
          ? card(
              <>
                <Label>Heaviest set</Label>
                <Body weight="700" style={{ fontSize: 22, lineHeight: 28 }}>{best.name}</Body>
                <Body tone="muted">
                  {(() => {
                    const u = unitFor('load', { display: {} }, units)!;
                    return `${formatSI(u, best.load)} × ${best.reps}`;
                  })()}
                </Body>
              </>,
            )
          : null}
        {top
          ? card(
              <>
                <Label>Worked hardest</Label>
                <Display size={24}>{muscleSlugLabel(top[0])}</Display>
              </>,
            )
          : null}
        {card(<MuscleSummary workout={w} bodyMassKg={w.bodyMassKg ?? profile.bodyMassKg} />)}
        {card(<WorkoutSharing workout={w} onShare={share} waitFor={agent.editing} />)}
        {card(<TextButton label="Every set of this workout" glyph="arrow.forward" onPress={() => router.push({ pathname: '/workout/history/[id]', params: { id: w.id } })} />)}
        {isFresh ? <Label style={{ marginTop: t.space.md }}>Saved on this phone · syncs when online</Label> : null}
      </Screen>
    </AgentEditScope>
  );
}

/** Heaviest effective load among done sets that have reps. */
function bestSet(w: Workout, ctx: Parameters<typeof setVolumeKg>[2]) {
  let best: { name: string; load: number; reps: number } | null = null;
  for (const e of w.exercises)
    for (const s of e.sets) {
      const v = setVolumeKg(e, s, ctx);
      const reps = s.values.reps;
      if (v == null || !reps || !s.doneAt) continue;
      const load = v / reps;
      if (!best || load > best.load) best = { name: e.name, load, reps };
    }
  return best;
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en', { day: 'numeric', month: 'short' });
