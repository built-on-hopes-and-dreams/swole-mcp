import { useState } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { Easing, FadeIn, LayoutAnimationConfig, useDerivedValue, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';
import { useNow } from '../../lib/useNow';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { usePageCovered } from '../../ui/backdrop/layers';
import { useDialog } from '../../ui/dialog/DialogHost';
import { Label } from '../../ui/Text';
import { ProgressFrame } from '../../ui/ProgressFrame';
import { HEADER_TEXT_MAX, timerButtonText } from './headerClock';
import { useUserScope } from '../../user/UserScope';
import { useWorkoutTimer, workoutTimer } from './timer';
import { LiveTimerSheet, TimerSheet, clockAnchor, timerView } from './TimerSheets';
import { useTimers } from './timers';
import { useTimerRing } from './useTimerRing';

/**
 * Header timer. Idle: tap to choose stopwatch or countdown (any length, on the duration wheels), or one of
 * the user's own that speak (ADR 0071).
 * Running: a ring around the button tracks it (countdown: full at the start, empty at zero;
 * stopwatch: fills once a minute); tap opens the live timer (big readout, +/- seconds, stop). Ticking a set with a rest
 * starts the same timer.
 *
 * Transitions (ADR 0037): the button's width follows the *shape* of its text (digits counted as
 * 0, figures tabular), so it changes only when the shape does ("Timer" → "Rest 1:30", 9:59 →
 * 10:00, → "Done"), never on a tick. A hidden copy of the content measures the new shape; the
 * width then eases there on the UI thread, and the ring is drawn from that same width in the same
 * frame, so box and ring move as one. The content keeps its natural width, centred and clipped by
 * the box, so it is never squeezed or cut short with an ellipsis while the box moves. When the state
 * changes (idle, running, stopped, done) the new content fades in from its first frame.
 */
/** The ring's stroke, and the gap between it and the button. */
const STROKE = 2;
const RING_GAP = 2;
/** What the frame adds on each side: gap + stroke. */
const RING = RING_GAP + STROKE;
const PAD_X = 10;
const GLYPH = 16;
const GLYPH_GAP = 6;
/** Room the hidden copy lays out in: wider than any text the button shows, so it never wraps or shrinks. */
const MEASURE_ROOM = 1000;
const EASE = Easing.out(Easing.cubic);

export function WorkoutTimer({ workoutId, height = 38 }: { workoutId: string; /** Outer height, ring included; fixed in every state. */ height?: number }) {
  const t = useTheme();
  const dialog = useDialog();
  const run = useWorkoutTimer(workoutId);
  const [lastCountdown, setLastCountdown] = useState(90);
  const now = useNow(1000, clockAnchor(run));
  const covered = usePageCovered();
  const ring = useTimerRing(run, covered ? now : null);
  const v = timerView(run, now, t);
  const shown = v.finished ? v.text : timerButtonText(v.prefix, v.text);
  const kind = !run ? 'idle' : v.finished ? 'done' : v.paused ? 'stopped' : 'running';
  const morph = useWidthMorph(t.motion.base);

  const { activeWorkout } = useUserScope();
  const timers = useTimers();
  const choose = () =>
    dialog.sheet((close) => (
      <TimerSheet
        initial={lastCountdown}
        timers={timers}
        close={close}
        onStart={(choice) =>
          close(() => {
            if (choice === 'stopwatch') workoutTimer.stopwatch(workoutId);
            else if (typeof choice === 'number') {
              setLastCountdown(choice);
              workoutTimer.countdown(workoutId, choice);
            } else workoutTimer.start(choice, { workoutId });
          })
        }
      />
    ));
  const live = () => dialog.sheet((close) => <LiveTimerSheet workoutId={workoutId} active={activeWorkout} onClose={() => close()} />);

  // flexShrink 0 in a row: the content keeps its natural width even when the box is narrower.
  const row = { flexDirection: 'row', alignItems: 'center', gap: GLYPH_GAP, paddingHorizontal: PAD_X, flexShrink: 0 } as const;
  return (
    <ProgressFrame progress={ring.progress} base={ring.lapped} color={v.color} trackColor={t.colors.line} radius={t.radius.field} gap={RING_GAP} stroke={STROKE} width={morph.width} style={{ height }}>
      {/* The ring's track is the outline in every state. */}
      <Pressable
        onPress={run ? live : choose}
        accessibilityRole="button"
        accessibilityLabel={run ? `Open timer, ${v.text}` : 'Start a timer'}
        hitSlop={8}
        style={({ pressed }) => ({
          height: height - 2 * RING,
          flexDirection: 'row',
          justifyContent: 'center',
          alignItems: 'center',
          overflow: 'hidden',
          borderRadius: t.radius.field,
          backgroundColor: pressed ? t.colors.raised : 'transparent',
        })}
      >
        {/* A new state is a new view: it fades in from its first frame, never shown first at full
            strength. The state the screen opens on is there at once. */}
        <LayoutAnimationConfig skipEntering>
          <Animated.View key={kind} entering={FadeIn.duration(t.motion.base)} style={row}>
            <Glyph name="timer" size={GLYPH} color={v.color} />
            <Label maxFontSizeMultiplier={HEADER_TEXT_MAX} style={{ color: v.color, fontVariant: ['tabular-nums'] }}>{shown}</Label>
          </Animated.View>
        </LayoutAnimationConfig>
      </Pressable>
      {/* Off-screen copy of the content at its natural width, digits as 0: it measures the shape. */}
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', left: 0, top: 0, width: MEASURE_ROOM, flexDirection: 'row', opacity: 0 }}>
        <View style={row} onLayout={(e) => morph.measured(Math.ceil(e.nativeEvent.layout.width) + 2 * RING)}>
          <View style={{ width: GLYPH, height: GLYPH }} />
          <Label maxFontSizeMultiplier={HEADER_TEXT_MAX} style={{ fontVariant: ['tabular-nums'] }}>{shapeOf(shown)}</Label>
        </View>
      </View>
    </ProgressFrame>
  );
}

/** The text's shape: every digit as 0. Tabular figures make it exactly as wide as the text. */
const shapeOf = (text: string) => text.replace(/[0-9]/g, '0');

/**
 * The header timer's one width driver, on the UI thread. `measured` takes the new shape's width:
 * the first one (and every one with reduced motion) is set as is; later ones ease from wherever the
 * box is now, also mid-way through an earlier move. The whole step runs as one UI-thread worklet,
 * so it reads the box's width in the same frame it starts the move from.
 */
function useWidthMorph(duration: number) {
  const reduce = useReducedMotion();
  const from = useSharedValue(0);
  const to = useSharedValue(0);
  const step = useSharedValue(1);
  const width = useDerivedValue(() => from.value + (to.value - from.value) * step.value);
  const measured = (w: number) =>
    scheduleOnUI(() => {
      'worklet';
      if (to.value === w) return;
      if (to.value === 0 || reduce) {
        from.value = w;
        to.value = w;
        step.value = 1;
        return;
      }
      from.value = from.value + (to.value - from.value) * step.value;
      to.value = w;
      step.value = 0;
      step.value = withTiming(1, { duration, easing: EASE });
    });
  return { width, measured };
}
