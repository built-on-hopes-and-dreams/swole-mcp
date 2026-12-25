import { useEffect, useState, type PropsWithChildren } from 'react';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Defs, Line, LinearGradient, Polygon, Stop } from 'react-native-svg';
import { blocksOf, type Workout } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { cardLook, glow, textGlow } from '../../ui/energy';
import { StatCell, type Stat } from '../../ui/StatStrip';
import { Figure, Kicker } from '../../ui/Text';
import { MuscleSummary } from './MuscleSummary';

type Exercises = Pick<Workout, 'exercises'>['exercises'];

/**
 * The running workout's scoreboard (ADR 0034, toned down in 0036). It answers "how far am I?" first:
 * the sets ticked out of every set planned (warm-ups and cool-downs too: they are part of getting
 * through the session), big, beside volume and records. Under them a rail with one segment per
 * exercise, in plan order, each filling with lime as its sets are ticked, so the whole session
 * reads at a glance and the exercise in progress glows. Then the muscles row. A faint lime tint
 * falls from the top; the panel ends in a shallow slash traced by a thin line that fades out.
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
    <ScorePanel edge="band">
      <View style={{ flexDirection: 'row', paddingTop: t.space.sm }}>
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
            <Figure size={t.type.hero} tone={lit ? 'accent' : 'ink'} style={lit ? textGlow(t, 'sm') : undefined}>
              {String(done)}
            </Figure>
            <Figure size={t.type.stat} tone="muted">
              {` / ${total}`}
            </Figure>
          </View>
        </View>
        <View style={{ flex: 1, borderLeftWidth: 1, borderColor: t.colors.line }}>
          {stats.map((s, i) => (
            <StatCell
              key={s.label}
              stat={s}
              style={{
                paddingHorizontal: t.space.md,
                paddingTop: i === 0 ? 0 : t.space.xs,
                paddingBottom: t.space.xs,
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
    </ScorePanel>
  );
}

/**
 * The scoreboard's frame, shared by the running workout, its recap and an opened post (ADR 0040): the surface with a
 * faint accent tint falling from the top. `edge` is how it ends: a `card` like the others, round at all four corners
 * (the recap); the `slash` under round top corners (a post); or, for the running workout's header, which runs edge to
 * edge, a `band` with the slash.
 */
export function ScorePanel({ children, edge }: PropsWithChildren<{ edge: 'card' | 'slash' | 'band' }>) {
  const t = useTheme();
  // The header's lime tint carries on from the top and is gone before the bottom edge, so the panel meets what is
  // under it without a seam.
  const tint = { backgroundImage: `linear-gradient(180deg, ${t.colors.wash} 0%, transparent ${t.effects.wash}%)` };
  if (edge === 'card')
    return (
      <View style={cardLook(t)}>
        <View style={{ borderRadius: t.radius.lg, overflow: 'hidden', ...tint }}>{children}</View>
      </View>
    );
  return (
    <View>
      <View style={{ ...(edge === 'slash' ? { borderTopLeftRadius: t.radius.lg, borderTopRightRadius: t.radius.lg, overflow: 'hidden' } : null), backgroundColor: t.colors.surface, ...tint }}>{children}</View>
      <Slash />
    </View>
  );
}

/**
 * One segment per exercise, as wide as its share of the planned sets, filled by its done sets. The
 * first exercise with sets left is the one in progress: its track lightens and its fill glows.
 * `finished`: a workout that has ended (its recap), where nothing is in progress.
 */
export function ExerciseRail({ exercises, finished = false }: { exercises: Exercises; finished?: boolean }) {
  const t = useTheme();
  if (exercises.length === 0) return null;
  // A superset is trained as one, so all of it is in progress.
  const current = finished ? [] : (blocksOf(exercises).find((b) => b.turns.some((x) => !x.set.doneAt))?.exercises ?? []);
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{ flexDirection: 'row', gap: t.space.xs, paddingHorizontal: t.space.md, paddingVertical: t.space.sm }}
    >
      {exercises.map((e) => (
        <RailSegment
          key={e.id}
          weight={Math.max(1, e.sets.length)}
          fill={e.sets.length ? e.sets.filter((s) => s.doneAt).length / e.sets.length : 0}
          live={current.includes(e)}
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
          // Solid, not the accent gradient: a 4 px line in a gradient reads as a smear (ADR 0035).
          { height: h, borderRadius: t.radius.pill, backgroundColor: t.colors.accent },
          // Only the exercise in progress glows, and only once it has something ticked.
          live && fill > 0 ? glow(t, 'sm') : null,
          bar,
        ]}
      />
    </View>
  );
}

/**
 * The panel's bottom edge: a shallow diagonal from the full panel on the left down to nothing on the
 * right, traced by a thin lime line (`effects.stroke`) that starts at `slash.strength` and fades out to the right, so it
 * marks the edge without shining. The line is inset by half its width so its ends are not clipped.
 */
function Slash() {
  const t = useTheme();
  const [w, setW] = useState(0);
  const { height: h, strength } = t.effects.slash;
  const stroke = t.effects.stroke;
  const inset = stroke / 2;
  return (
    <View style={{ height: h }} onLayout={(e) => setW(e.nativeEvent.layout.width)} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {w > 0 ? (
        <Svg width={w} height={h}>
          <Defs>
            <LinearGradient id="slash" x1="0" y1="0" x2={w} y2="0" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={t.colors.accent} stopOpacity={strength} />
              <Stop offset="1" stopColor={t.colors.accent} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Polygon points={`0,0 ${w},0 0,${h}`} fill={t.colors.surface} />
          <Line x1={0} y1={h - inset} x2={w} y2={inset} stroke="url(#slash)" strokeWidth={stroke} />
        </Svg>
      ) : null}
    </View>
  );
}
