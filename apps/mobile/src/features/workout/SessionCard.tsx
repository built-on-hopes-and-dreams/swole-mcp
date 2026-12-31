import { useState } from 'react';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { bestMedal, formatSI, metric, recordAchievements, setLabels, setName, type MetricId, type ResolvedUnits, type Workout, type WorkoutExercise } from '@swole/shared';
import { dayDate } from '../../lib/dates';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { Badge, BADGE } from '../../ui/Badge';
import { cardLook } from '../../ui/energy';
import { MEDAL_NAMES, Medal } from '../../ui/Medal';
import { Body, Label } from '../../ui/Text';
import { WORKOUT, planFields } from '../live/fields';
import { AgentRow } from '../live/AgentRow';
import { setMedals } from '../performance/present';
import { unitFor } from './format';

/** One finished workout as one exercise's history shows it: when, its sets with the medals they hold. A tap opens the workout at this exercise. */
export function SessionCard({ workout: w, exerciseId, units }: { workout: Workout; exerciseId: string; units: ResolvedUnits }) {
  const t = useTheme();
  const [pressed, setPressed] = useState(false);
  const entries = w.exercises.filter((e) => e.exerciseId === exerciseId);
  const ids = new Set(entries.map((e) => e.id));
  // Its PRs (ADR 0024) by the workout list's rule: the best medal, and how many sets or session totals of this exercise hold one.
  const mine = w.records.filter((r) => ids.has(r.exerciseInstanceId));
  const best = bestMedal(mine);
  const prs = best ? recordAchievements(mine).length : 0;
  const medals = setMedals(mine);
  const lines = entries.map((e) => {
    const labels = setLabels(e.sets);
    return e.sets.flatMap((s, i) => (s.doneAt ? [{ set: s, label: labels[i]!, says: setLine(e.metrics, s.values, e, units), medal: medals.get(s.id) }] : []));
  });
  const says = [
    w.name,
    dayDate(w.startedAt),
    ...(best ? [`${prs} ${prs === 1 ? 'PR' : 'PRs'}, best ${MEDAL_NAMES[best].toLowerCase()}`] : []),
    ...lines.flat().map((l) => `${setName(l.set.type, l.label)} ${l.says}${l.medal ? `, ${MEDAL_NAMES[l.medal]} medal` : ''}`),
  ].join(', ');
  return (
    <AgentRow root="workouts" id={w.id} radius={t.radius.lg} only={[WORKOUT.name, WORKOUT.startedAt, WORKOUT.records, ...entries.flatMap((e) => planFields('workout').exercise(e.id))]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={says}
        accessibilityHint="Opens the workout at this exercise"
        onPress={() => router.push({ pathname: '/workout/history/[id]', params: { id: w.id, at: entries[0]!.id } })}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        style={{ gap: t.space.md, padding: t.space.md, ...cardLook(t, pressed) }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>
          <Badge glyph="dumbbell" />
          <View style={{ flex: 1, gap: t.space.xxs }}>
            <Body weight="700">{w.name}</Body>
            <Label>{dayDate(w.startedAt)}</Label>
          </View>
          {best ? <Medal rank={best} size={16} count={prs} /> : null}
          <Glyph name="chevron.forward" size={16} color={t.colors.inkMuted} />
        </View>
        {lines.map((sets, i) => (
          <View key={entries[i]!.id} style={{ gap: t.space.sm }}>
            {sets.length === 0 ? <Body tone="muted">No sets finished</Body> : null}
            {sets.map(({ set, label, says: line, medal }) => (
              // The set's number stands under the middle of the disc above it, its value under the name.
              <View key={set.id} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>
                <Body weight="700" style={{ width: BADGE, textAlign: 'center', color: t.colors.setType[set.type], fontVariant: ['tabular-nums'] }}>{label}</Body>
                <Body style={{ flexShrink: 1, fontVariant: ['tabular-nums'] }}>{line}</Body>
                {medal ? <Medal rank={medal} size={16} /> : null}
              </View>
            ))}
          </View>
        ))}
      </Pressable>
    </AgentRow>
  );
}

/** "50 kg × 8 reps". */
function setLine(metrics: readonly MetricId[], values: Partial<Record<MetricId, number>>, e: Pick<WorkoutExercise, 'display'>, units: ResolvedUnits) {
  return metrics
    .map((m) => {
      const v = values[m];
      if (v == null) return null;
      const u = unitFor(m, e as WorkoutExercise, units);
      if (u == null) return m === 'reps' ? `${v} reps` : `${metric(m).label} ${v}`;
      return `${m === 'added_load' ? '+' : m === 'assistance' ? '−' : ''}${formatSI(u, v, true)}`;
    })
    .filter(Boolean)
    .join(' × ');
}
