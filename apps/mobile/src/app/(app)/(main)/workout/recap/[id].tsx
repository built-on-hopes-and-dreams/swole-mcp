import type { ReactNode } from 'react';
import { useMemo } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { totalWork, bestMedal, formatSI, muscleSlugLabel, muscleStimulus, recordAchievements, setVolumeKg, type Workout } from '@swole/shared';
import { useStatBasis } from '../../../../../features/exercises/catalog';
import { useProfile } from '../../../../../features/profile/data';
import { durationOf, headlineOf, supportingStats, unitFor, workoutStats } from '../../../../../features/workout/format';
import { useActiveWorkout } from '../../../../../features/workout/hooks';
import { useWorkout, useWorkoutForeignVersion } from '../../../../../features/workout/history';
import { WORKOUT, planFields } from '../../../../../features/live/fields';
import { MuscleSummary } from '../../../../../features/workout/MuscleSummary';
import { FuelStrip } from '../../../../../features/workout/FuelStrip';
import { ExerciseRail, ScorePanel } from '../../../../../features/workout/WorkoutSummary';
import { BlockHead, ExerciseBreakdown, Fact, Headline, RecapBlock, STAT_GLYPH } from '../../../../../features/workout/RecapParts';
import { changeFrom, changeText, exerciseLines } from '../../../../../features/workout/recap';
import { TemplateOffer } from '../../../../../features/templates/TemplateOffer';
import { usePreviousTemplateWorkout } from '../../../../../features/templates/hooks';
import { RecordList, prCount } from '../../../../../features/performance/RecordList';
import { WorkoutSharing, useShareComposer } from '../../../../../features/social/WorkoutSharing';
import { useTheme } from '../../../../../theme/ThemeProvider';
import { useUserScope } from '../../../../../user/UserScope';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLiveMarkView } from '../../../../../data/useMarks';
import { AgentEditScope, LiveMark } from '../../../../../ui/AgentEdit';
import { PrimaryButton } from '../../../../../ui/Button';
import { Medal, MEDAL_NAMES } from '../../../../../ui/Medal';
import { Screen } from '../../../../../ui/Screen';
import { StatCell, type Stat } from '../../../../../ui/StatStrip';
import { TabHeader } from '../../../../../ui/TabHeader';
import { TextButton } from '../../../../../ui/TextButton';
import { Body, Label } from '../../../../../ui/Text';

/**
 * After a workout (ADR 0040): the same scoreboard as the running workout, now final. The headline
 * number with how it moved since the last workout of the same template, time and records beside it,
 * the rail of exercises and the muscles worked. Then the heaviest set and the muscle worked hardest
 * side by side, the medals, where the effort went exercise by exercise, and who sees it. On a fresh finish the blocks drop in one by one, and what
 * to do with the plan (update the template, or keep a blank workout as one) comes first. Every
 * block follows the stored workout, so an agent's change through MCP shows here as it syncs.
 */
export default function Recap() {
  const t = useTheme();
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const w = useWorkout(id);
  const { profile, units } = useProfile();
  const basis = useStatBasis();
  const lastPlan = useActiveWorkout((s) => s.lastPlan);
  const lastPlanForeign = useActiveWorkout((s) => s.lastPlanForeign);
  const notice = useActiveWorkout((s) => s.finishNotice);
  const foreign = useWorkoutForeignVersion(id);
  const share = useShareComposer(w);
  const { marks } = useUserScope();
  const insets = useSafeAreaInsets();
  const agent = useLiveMarkView(marks, 'workouts', id);
  const prev = usePreviousTemplateWorkout(w);
  const bodyMassKg = w?.bodyMassKg ?? profile.bodyMassKg;
  const lines = useMemo(() => (w ? exerciseLines(w, { ...basis, bodyMassKg }) : []), [w, basis, bodyMassKg]);

  if (!w) {
    return (
      <Screen footer={<PrimaryButton label="Home" onPress={() => router.dismissTo('/')} />}>
        <TabHeader kicker="Workout" title="Workout not found" />
      </Screen>
    );
  }

  // The weigh-in saved with the workout, if any: old workouts keep the numbers they had.
  const ctx = { ...basis, bodyMassKg };
  const stats = workoutStats(w, ctx, units);
  const head = headlineOf(stats);
  const moved = prev ? changeFrom(head.value, workoutStats(prev, { ...basis, bodyMassKg: prev.bodyMassKg ?? profile.bodyMassKg }, units)[head.id].value) : null;
  const top = Object.entries(muscleStimulus(w, ctx)).sort((a, b) => totalWork(b[1]) - totalWork(a[1]))[0];
  const best = bestSet(w, ctx);
  const medals = recordAchievements(w.records).length;
  const medal = bestMedal(w.records);
  const isFresh = fresh === '1';
  // The plan as it was in the workout (skipped sets too): only right after finishing. Once an agent
  // has changed the saved workout (another version), the offer works from what it saved.
  const plan = isFresh && lastPlan?.id === w.id ? (lastPlanForeign === foreign ? lastPlan : w) : null;

  let i = 0;
  const block = (children: ReactNode, framed = true) => (
    <RecapBlock index={i++} fresh={isFresh} framed={framed}>
      {children}
    </RecapBlock>
  );

  const side: Stat[] = [
    { label: 'Time', value: durationOf(w), icon: 'timer' },
    ...supportingStats(stats, 1).map(({ id, ...s }) => ({ ...s, icon: STAT_GLYPH[id] })),
    {
      label: 'PRs',
      value: String(medals),
      icon: 'trophy',
      tone: medals > 0 ? 'accent' : 'ink',
      lead: medal ? { mark: <Medal rank={medal} />, label: `best ${MEDAL_NAMES[medal].toLowerCase()} medal` } : undefined,
    },
  ];

  return (
    <AgentEditScope editing={agent.editing} shown={agent.shown} what="workout" inset={insets.top} style={{ flex: 1 }}>
      <Screen footer={<PrimaryButton label={isFresh ? 'Continue' : 'Home'} onPress={() => router.dismissTo('/')} />}>
        <LiveMark field={WORKOUT.name}>
          <TabHeader kicker={isFresh ? 'Workout done · saved' : `Workout · ${shortDate(w.startedAt)}`} title={w.name} lines={2} />
        </LiveMark>

        <View style={{ gap: t.space.md }}>
          {/* Finishing moved its end (it ran past 24 hours): said once, right after finishing. */}
          {isFresh && notice?.workoutId === w.id ? <Body tone="muted">{notice.message}</Body> : null}
          {/* The one thing here that asks something: first, never under the Continue button. */}
          {plan ? <TemplateOffer workout={w} plan={plan} waitFor={agent.editing} wrap={(c) => block(c)} /> : null}

          {block(
            <LiveMark field={[...planFields('workout').exercises, WORKOUT.bodyMassKg, WORKOUT.startedAt, WORKOUT.endedAt, WORKOUT.records]}>
              <ScorePanel rounded>
                <View style={{ flexDirection: 'row', paddingTop: t.space.sm }}>
                  <View style={{ flex: 1, paddingHorizontal: t.space.md, justifyContent: 'center' }}>
                    <Headline
                      glyph={STAT_GLYPH[head.id]}
                      label={head.label}
                      value={head.text}
                      change={prev && moved != null ? { text: changeText(moved), up: changeText(moved) === 'Same' ? null : moved > 0, when: shortDate(prev.startedAt) } : null}
                    />
                  </View>
                  <View style={{ flex: 1, borderLeftWidth: 1, borderColor: t.colors.line }}>
                    {side.map((s, n) => (
                      <StatCell
                        key={s.label}
                        stat={s}
                        style={{ paddingHorizontal: t.space.md, paddingTop: n === 0 ? 0 : t.space.xs, paddingBottom: t.space.xs, borderTopWidth: n === 0 ? 0 : 1, borderColor: t.colors.line }}
                      />
                    ))}
                  </View>
                </View>
                <ExerciseRail exercises={w.exercises} finished />
                <View style={{ borderTopWidth: 1, borderColor: t.colors.line }}>
                  <MuscleSummary workout={w} bodyMassKg={bodyMassKg} framed={false} />
                </View>
              </ScorePanel>
            </LiveMark>,
            false,
          )}

          {best || top
            ? block(
                <View style={{ flexDirection: 'row', gap: t.space.md }}>
                  {best ? <Fact glyph="dumbbell" label="Heaviest set" value={best.name} line={`${formatSI(unitFor('load', { display: {} }, units)!, best.load)} × ${best.reps}`} /> : null}
                  {top ? <Fact glyph="muscle" label="Worked hardest" value={muscleSlugLabel(top[0])} /> : null}
                </View>,
                false,
              )
            : null}

          {block(<FuelStrip startedAt={w.startedAt} endedAt={w.endedAt} units={units} />)}

          {w.records.length
            ? block(
                <LiveMark field={WORKOUT.records} style={{ gap: t.space.sm }}>
                  <BlockHead glyph="trophy" text={prCount(w)} aside={medal ? <Medal rank={medal} size={18} /> : null} />
                  <RecordList workout={w} units={units} limit={5} onOpen={(exerciseId) => router.push({ pathname: '/exercise/[id]', params: { id: exerciseId } })} />
                </LiveMark>,
              )
            : null}

          {lines.length
            ? block(
                <LiveMark field={planFields('workout').exercises} style={{ gap: t.space.xs }}>
                  <BlockHead glyph="layers" text={`${lines.length} ${lines.length === 1 ? 'exercise' : 'exercises'}`} />
                  <ExerciseBreakdown lines={lines} units={units} onOpen={(exerciseId) => router.push({ pathname: '/exercise/[id]', params: { id: exerciseId } })} />
                </LiveMark>,
              )
            : null}

          {block(<WorkoutSharing workout={w} onShare={share} waitFor={agent.editing} />)}
          {block(
            <TextButton label="Every set of this workout" glyph="arrow.forward" onPress={() => router.push({ pathname: '/workout/history/[id]', params: { id: w.id } })} />,
            false,
          )}
          {isFresh ? <Label>Saved on this phone · syncs when online</Label> : null}
        </View>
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
