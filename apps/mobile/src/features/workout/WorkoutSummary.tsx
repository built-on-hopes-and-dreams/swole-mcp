import { useEffect, type ReactNode } from 'react';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import type { GlyphSlot, Workout } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { Body, Label } from '../../ui/Text';
import { MuscleSummary } from './MuscleSummary';

type Exercises = Pick<Workout, 'exercises'>['exercises'];

/** One figure on the summary's line: an icon, the value, a short word after it. */
export interface SummaryFigure {
  icon: GlyphSlot;
  value: string;
  /** Word after the value ("sets", "PRs"); left out when the value carries its unit ("4,250 kg"). */
  unit?: string;
  /** What a screen reader hears. */
  label: string;
  /** Read out as a progress bar, with its value (progress). */
  range?: { now: number; max: number };
  /** Lit in the accent (progress once a set is ticked, records once there is one). */
  lit?: boolean;
  /** A mark after the figure (the best medal). */
  trailing?: ReactNode;
}

/**
 * The running workout's summary (ADR 0035): the lower half of the screen's top panel, under the
 * header, on the same surface. Kept small so the exercise cards are what the screen is about: one
 * line of figures with icons (progress, volume, records), a thin rail with one segment per exercise
 * that fills as sets are ticked, then the muscles row, folded. The panel's hairline parts it from
 * the cards.
 */
export function WorkoutSummary({
  workout,
  figures,
  bodyMassKg,
  ready,
}: {
  workout: Pick<Workout, 'exercises'>;
  /** Figures after progress: volume, records. */
  figures: readonly SummaryFigure[];
  bodyMassKg: number | null;
  /** False until the screen's slide-in ends: the muscle sums wait for it (ADR 0003). */
  ready: boolean;
}) {
  const t = useTheme();
  // Progress counts every set planned, warm-ups and cool-downs too: they are part of getting
  // through the session. (The End sheet's "Sets" counts only sets that count toward totals.)
  const total = workout.exercises.reduce((n, e) => n + e.sets.length, 0);
  const done = workout.exercises.reduce((n, e) => n + e.sets.filter((s) => s.doneAt).length, 0);
  const progress: SummaryFigure = {
    icon: 'layers',
    value: `${done}/${total}`,
    unit: 'sets',
    label: `${done} of ${total} sets ticked`,
    lit: done > 0,
    range: { now: done, max: total },
  };
  return (
    <View style={{ backgroundColor: t.colors.surface, borderBottomWidth: 1, borderColor: t.colors.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.space.sm, paddingHorizontal: t.space.md, paddingTop: t.space.sm }}>
        {[progress, ...figures].map((f) => (
          <Figure key={f.label} figure={f} />
        ))}
      </View>
      <ExerciseRail exercises={workout.exercises} />
      <View style={{ borderTopWidth: 1, borderColor: t.colors.line }}>
        <MuscleSummary workout={workout} bodyMassKg={bodyMassKg} defaultOpen={false} framed={false} ready={ready} />
      </View>
    </View>
  );
}

function Figure({ figure: f }: { figure: SummaryFigure }) {
  const t = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={f.label}
      accessibilityRole={f.range ? 'progressbar' : undefined}
      accessibilityValue={f.range ? { min: 0, max: f.range.max, now: f.range.now } : undefined}
      style={{ flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}
    >
      <Glyph name={f.icon} size={t.type.kickerGlyph} color={f.lit ? t.colors.accent : t.colors.inkMuted} />
      <Body weight="700" tone={f.lit ? 'accent' : 'ink'} numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>
        {f.value}
      </Body>
      {f.unit ? <Label tone="muted">{f.unit}</Label> : null}
      {f.trailing}
    </View>
  );
}

/**
 * One segment per exercise, as wide as its share of the planned sets, filled by its ticked sets.
 * The first exercise with sets left is in progress: its track is a step lighter.
 */
function ExerciseRail({ exercises }: { exercises: Exercises }) {
  const t = useTheme();
  if (exercises.length === 0) return null;
  const current = exercises.findIndex((e) => e.sets.some((s) => !s.doneAt));
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{ flexDirection: 'row', gap: t.space.xs, paddingHorizontal: t.space.md, paddingTop: t.space.sm, paddingBottom: t.space.md }}
    >
      {exercises.map((e, i) => (
        <RailSegment
          key={e.id}
          weight={Math.max(1, e.sets.length)}
          fill={e.sets.length ? e.sets.filter((s) => s.doneAt).length / e.sets.length : 0}
          live={i === current}
        />
      ))}
    </View>
  );
}

function RailSegment({ weight, fill, live }: { weight: number; fill: number; live: boolean }) {
  const t = useTheme();
  const shown = useSharedValue(fill);
  useEffect(() => {
    shown.value = withTiming(fill, { duration: t.motion.base, easing: Easing.out(Easing.cubic) });
  }, [fill, shown, t.motion.base]);
  const bar = useAnimatedStyle(() => ({ width: `${shown.value * 100}%` }));
  const h = t.effects.rail;
  return (
    <View style={{ flex: weight, height: h, borderRadius: t.radius.pill, backgroundColor: live ? t.colors.edge : t.colors.raised, overflow: 'hidden' }}>
      <Animated.View style={[{ height: h, borderRadius: t.radius.pill, backgroundColor: t.colors.accent }, bar]} />
    </View>
  );
}
