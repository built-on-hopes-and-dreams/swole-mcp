import { useState, type ReactNode } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { differsFromTemplate, formatSI, muscleSlugLabel, muscleStimulus, setVolumeKg, type Workout } from '@swole/shared';
import { useExerciseFacts } from '../../../../../features/exercises/catalog';
import { useProfile } from '../../../../../features/profile/data';
import { durationOf, unitFor, workoutStats } from '../../../../../features/workout/format';
import { useActiveWorkout } from '../../../../../features/workout/hooks';
import { useWorkout } from '../../../../../features/workout/history';
import { MuscleSummary } from '../../../../../features/workout/MuscleSummary';
import { templateById, updateTemplateFrom } from '../../../../../features/workout/templates';
import { useTheme } from '../../../../../theme/ThemeProvider';
import { GhostButton, PrimaryButton } from '../../../../../ui/Button';
import { Masthead } from '../../../../../ui/Masthead';
import { Screen } from '../../../../../ui/Screen';
import { StatStrip } from '../../../../../ui/StatStrip';
import { Body, Display, Label } from '../../../../../ui/Text';

/**
 * After a workout: a short "wrapped" of the session, cards dropping in one by one. Also the
 * read-only view of a past workout (from Home → Recent), without the celebration copy.
 */
export default function Recap() {
  const t = useTheme();
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const w = useWorkout(id);
  const { profile, units } = useProfile();
  const facts = useExerciseFacts();
  const [templateSaved, setTemplateSaved] = useState(false);
  const lastPlan = useActiveWorkout((s) => s.lastPlan);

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
  const template = w.templateId ? templateById(w.templateId) : undefined;
  const plan = lastPlan?.id === w.id ? lastPlan : null;
  const canUpdateTemplate = fresh === '1' && template && plan && !templateSaved && differsFromTemplate(plan, template);
  const isFresh = fresh === '1';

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
    <Screen
      footer={
        <View style={{ gap: t.space.sm }}>
          {canUpdateTemplate ? (
            <GhostButton
              label={`Update "${template!.name}" template`}
              tone="accent"
              onPress={() => {
                updateTemplateFrom(plan!);
                setTemplateSaved(true);
              }}
            />
          ) : null}
          <PrimaryButton label={isFresh ? 'Continue' : 'Home'} onPress={() => router.dismissTo('/')} />
        </View>
      }
    >
      <Masthead right={isFresh ? 'Saved' : shortDate(w.startedAt)} />
      <View style={{ marginTop: t.space.xl, marginBottom: t.space.lg, gap: t.space.sm }}>
        <Label tone="accent">{isFresh ? 'Workout done' : 'Workout'}</Label>
        <Display size={32} numberOfLines={2}>{w.name}</Display>
      </View>

      {card(
        <>
          <Label>Time under the bar</Label>
          <Display size={32} style={{ fontVariant: ['tabular-nums'] }}>{durationOf(w)}</Display>
        </>,
      )}
      {card(
        <>
          <Label>Total volume</Label>
          <Display size={32} tone="accent">{stats.volume.text}</Display>
        </>,
      )}
      {card(
        <StatStrip
          stats={[
            { label: 'Sets', value: stats.sets.text },
            { label: 'Reps', value: stats.reps.text },
            { label: 'Exercises', value: stats.exercises.text },
          ]}
        />,
      )}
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
      {templateSaved ? <Body tone="success">Template updated.</Body> : null}
      {isFresh ? <Label style={{ marginTop: t.space.md }}>Saved on this phone · syncs when online</Label> : null}
    </Screen>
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
