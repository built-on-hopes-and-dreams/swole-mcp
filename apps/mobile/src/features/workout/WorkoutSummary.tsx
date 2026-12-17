import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Defs, FeGaussianBlur, Filter, Line, LinearGradient, Polygon, Stop } from 'react-native-svg';
import type { Workout } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { accentFill, glow, textGlow } from '../../ui/energy';
import { StatCell, type Stat } from '../../ui/StatStrip';
import { Display, Kicker } from '../../ui/Text';
import { MuscleSummary } from './MuscleSummary';

type Exercises = Pick<Workout, 'exercises'>['exercises'];

/**
 * The running workout's scoreboard (ADR 0034). It answers "how far am I?" first: the sets ticked
 * out of every set planned (warm-ups and cool-downs too: they are part of getting through the
 * session), huge, beside volume and records. Under them a rail with one segment per exercise,
 * in plan order, each filling with lime as its sets are ticked, so the whole session reads at a
 * glance and the exercise in progress glows. Then the muscles row. The panel ends in a slash: its
 * bottom edge cuts diagonally, traced by a lime line, and the exercise list starts below it.
 */
export function WorkoutSummary({
  workout,
  stats,
  bodyMassKg,
  ready,
}: {
  workout: Pick<Workout, 'exercises'>;
  /** The scoreboard's side column: volume, records. */
  stats: readonly Stat[];
  bodyMassKg: number | null;
  /** False until the screen's slide-in ends: the muscle sums wait for it (ADR 0003). */
  ready: boolean;
}) {
  const t = useTheme();
  const total = workout.exercises.reduce((n, e) => n + e.sets.length, 0);
  const done = workout.exercises.reduce((n, e) => n + e.sets.filter((s) => s.doneAt).length, 0);
  const lit = done > 0;
  return (
    <View>
      <View
        style={{
          backgroundColor: t.colors.surface,
          // The lime wash falls from the top and is gone before the bottom edge, so the panel meets
          // the slash (plain surface) without a seam.
          backgroundImage: `linear-gradient(180deg, ${t.colors.accentSoft} 0%, transparent ${t.effects.wash}%)`,
        }}
      >
        <View style={{ flexDirection: 'row', paddingTop: t.space.md }}>
          <View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={`${done} of ${total} sets ticked`}
            accessibilityValue={{ min: 0, max: total, now: done }}
            style={{ flex: 1, paddingHorizontal: t.space.md, gap: t.space.xs, justifyContent: 'center' }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
              <Glyph name="layers" size={t.type.kickerGlyph} color={t.colors.accent} />
              <Kicker>Progress</Kicker>
            </View>
            {/* Done and the total share one baseline. */}
            <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
              <Display size={t.type.hero} tone={lit ? 'accent' : 'ink'} style={lit ? textGlow(t, 'md') : undefined}>
                {String(done)}
              </Display>
              <Display size={t.type.stat} tone="muted">
                {` / ${total}`}
              </Display>
            </View>
          </View>
          <View style={{ flex: 1, borderLeftWidth: 1, borderColor: t.colors.line }}>
            {stats.map((s, i) => (
              <StatCell
                key={s.label}
                stat={s}
                style={{
                  paddingHorizontal: t.space.md,
                  paddingTop: i === 0 ? 0 : t.space.sm,
                  paddingBottom: t.space.sm,
                  borderTopWidth: i === 0 ? 0 : 1,
                  borderColor: t.colors.line,
                }}
              />
            ))}
          </View>
        </View>
        <ExerciseRail exercises={workout.exercises} />
        <View style={{ borderTopWidth: 1, borderColor: t.colors.line }}>
          <MuscleSummary workout={workout} bodyMassKg={bodyMassKg} defaultOpen={false} framed={false} ready={ready} />
        </View>
      </View>
      <Slash />
    </View>
  );
}

/**
 * One segment per exercise, as wide as its share of the planned sets, filled by its done sets. The
 * first exercise with sets left is the one in progress: its track lightens and its fill glows.
 */
function ExerciseRail({ exercises }: { exercises: Exercises }) {
  const t = useTheme();
  if (exercises.length === 0) return null;
  const current = exercises.findIndex((e) => e.sets.some((s) => !s.doneAt));
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{ flexDirection: 'row', gap: t.space.xs, padding: t.space.md }}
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
  // Width, not scale: a scaled bar would squash its rounded ends and its glow.
  const bar = useAnimatedStyle(() => ({ width: `${shown.value * 100}%` }));
  const h = t.effects.rail;
  return (
    <View style={{ flex: weight, height: h, borderRadius: t.radius.pill, backgroundColor: live ? t.colors.edge : t.colors.raised }}>
      <Animated.View
        style={[
          { height: h, borderRadius: t.radius.pill, ...accentFill(t) },
          live ? glow(t, 'md') : fill === 1 ? glow(t, 'sm') : null,
          bar,
        ]}
      />
    </View>
  );
}

/**
 * The panel's bottom edge: a diagonal from the full panel on the left down to nothing on the right,
 * traced by a lime gradient line that throws the theme's glow. The line is inset by half its width
 * so its ends are not clipped.
 */
function Slash() {
  const t = useTheme();
  const [w, setW] = useState(0);
  const { height: h, stroke } = t.effects.slash;
  const inset = stroke / 2;
  return (
    <View style={{ height: h }} onLayout={(e) => setW(e.nativeEvent.layout.width)} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {w > 0 ? (
        <Svg width={w} height={h}>
          <Defs>
            <LinearGradient id="slash" x1="0" y1="0" x2={w} y2="0" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={t.colors.accent} />
              <Stop offset="1" stopColor={t.colors.accentEnd} />
            </LinearGradient>
            <Filter id="slashGlow" x="-10%" y="-100%" width="120%" height="300%">
              <FeGaussianBlur stdDeviation={t.effects.glow.sm / 2} />
            </Filter>
          </Defs>
          <Polygon points={`0,0 ${w},0 0,${h}`} fill={t.colors.surface} />
          <Line x1={0} y1={h - inset} x2={w} y2={inset} stroke={t.colors.glow} strokeWidth={stroke} filter="url(#slashGlow)" />
          <Line x1={0} y1={h - inset} x2={w} y2={inset} stroke="url(#slash)" strokeWidth={stroke} />
        </Svg>
      ) : null}
    </View>
  );
}
