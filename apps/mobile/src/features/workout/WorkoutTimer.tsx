import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { Easing, FadeIn, LayoutAnimationConfig, useDerivedValue, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';
import { formatElapsed, formatElapsedMs, useNow } from '../../lib/useNow';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { useDialog } from '../../ui/dialog/DialogHost';
import { DurationInput } from '../../ui/duration/DurationInput';
import { formatDuration } from '../../ui/duration/format';
import { Display, Label } from '../../ui/Text';
import { SheetTitle } from '../../ui/SheetTitle';
import { ProgressFrame } from '../../ui/ProgressFrame';
import { HEADER_TEXT_MAX, timerButtonText } from './headerClock';
import { useWorkoutTimer, workoutTimer, type TimerRun } from './timer';
import { useTimerRing } from './useTimerRing';

const COUNTDOWN_PRESETS = [60, 120, 180, 300, 600] as const;
const COUNTDOWN_MAX = 2 * 3600;

/**
 * Header timer. Idle: tap to choose stopwatch or countdown (any length, on the duration wheels).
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
  const ring = useTimerRing(run);
  const v = timerView(run, now, t);
  const shown = v.finished ? v.text : timerButtonText(v.prefix, v.text);
  const kind = !run ? 'idle' : v.finished ? 'done' : v.paused ? 'stopped' : 'running';
  const morph = useWidthMorph(t.motion.base);

  const choose = () =>
    dialog.sheet((close) => (
      <TimerSheet
        initial={lastCountdown}
        onStart={(choice) =>
          close(() => {
            if (choice === 'stopwatch') workoutTimer.stopwatch(workoutId);
            else {
              setLastCountdown(choice);
              workoutTimer.countdown(workoutId, choice);
            }
          })
        }
      />
    ));
  const live = () => dialog.sheet((close) => <LiveTimerSheet workoutId={workoutId} onClose={() => close()} />);

  // flexShrink 0 in a row: the content keeps its natural width even when the box is narrower.
  const row = { flexDirection: 'row', alignItems: 'center', gap: GLYPH_GAP, paddingHorizontal: PAD_X, flexShrink: 0 } as const;
  return (
    <ProgressFrame progress={ring.progress} base={ring.lapped} color={v.color} trackColor={t.colors.line} radius={t.radius.sm} gap={RING_GAP} stroke={STROKE} width={morph.width} style={{ height }}>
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
          borderRadius: t.radius.sm,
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

/**
 * Where the timer's seconds turn over: a running stopwatch's start, a countdown's end. A stopped
 * stopwatch, or no timer, holds still: no re-renders.
 */
const clockAnchor = (run: TimerRun | null) => (!run ? null : run.mode === 'countdown' ? run.endsAt : run.pausedAt == null ? run.since : null);

/** What a timer shows right now: text, colour, finished. Shared by the button and the live sheet. */
function timerView(run: TimerRun | null, now: number, t: ReturnType<typeof useTheme>) {
  const remaining = run?.mode === 'countdown' ? Math.ceil((run.endsAt - now) / 1000) : null;
  const finished = remaining !== null && remaining <= 0;
  const prefix = run?.mode === 'countdown' && run.rest ? 'Rest ' : '';
  const paused = run?.mode === 'stopwatch' && run.pausedAt != null;
  const text = !run
    ? 'Timer'
    : run.mode === 'stopwatch'
      ? paused
        ? formatElapsedMs(run.pausedAt! - run.since) // stopped: exact to the millisecond
        : formatElapsed(now - run.since)
      : finished
        ? 'Done'
        : formatDuration(remaining!);
  const color = finished ? t.colors.success : paused ? t.colors.ink : run ? t.colors.accent : t.colors.ink;
  return { remaining, finished, paused, prefix, text, color };
}

const STEPS = [5, 10, 30] as const;

/** The running timer, big: ring + readout, +/- seconds on a countdown, stop. Closes when it ends. */
function LiveTimerSheet({ workoutId, onClose }: { workoutId: string; onClose: () => void }) {
  const t = useTheme();
  const run = useWorkoutTimer(workoutId);
  const now = useNow(1000, clockAnchor(run));
  const ring = useTimerRing(run);
  const v = timerView(run, now, t);
  const closed = useRef(false);
  useEffect(() => {
    // Reset, stopped countdown, or "Done" cleared itself: nothing left to show.
    if (!run && !closed.current) {
      closed.current = true;
      onClose();
    }
  }, [run, onClose]);
  const countdown = run?.mode === 'countdown' && !v.finished;
  const title = !run ? 'Timer' : run.mode === 'stopwatch' ? 'Stopwatch' : run.rest ? 'Rest' : 'Countdown';

  return (
    <View style={{ gap: t.space.lg, alignItems: 'center' }}>
      <View style={{ alignSelf: 'stretch' }}>
        <SheetTitle kicker={title} glyph="timer" />
      </View>
      <ProgressFrame progress={ring.progress} base={ring.lapped} color={v.color} trackColor={t.colors.line} radius={110} stroke={6} gap={0}>
        <View style={{ width: 220, height: 220, alignItems: 'center', justifyContent: 'center' }}>
          <Display size={v.text.length > 8 ? 36 : v.text.length > 5 ? 44 : 56} tabular style={{ color: v.finished ? v.color : t.colors.ink }}>
            {v.text}
          </Display>
          {v.paused ? <Label>Stopped</Label> : null}
        </View>
      </ProgressFrame>
      {countdown ? (
        <View style={{ gap: t.space.sm, alignSelf: 'stretch' }}>
          {[1, -1].map((sign) => (
            <View key={sign} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm, justifyContent: 'center' }}>
              {STEPS.map((n) => (
                <Chip
                  key={n}
                  label={`${sign > 0 ? '+' : '−'}${n}s`}
                  // Taking off more than is left would end it on the spot; the engine keeps 1 s.
                  disabled={sign < 0 && (v.remaining ?? 0) <= 1}
                  accessibilityLabel={`${sign > 0 ? 'Add' : 'Take off'} ${n} seconds`}
                  onPress={() => workoutTimer.adjust(sign * n)}
                />
              ))}
            </View>
          ))}
        </View>
      ) : null}
      {run?.mode === 'stopwatch' ? (
        v.paused ? (
          <View style={{ flexDirection: 'row', gap: t.space.sm, alignSelf: 'stretch' }}>
            <GhostButton label="Reset" tone="danger" onPress={() => workoutTimer.reset()} style={{ flex: 1 }} />
            <GhostButton label="Continue" tone="accent" solid onPress={() => workoutTimer.resume()} style={{ flex: 1 }} />
          </View>
        ) : (
          <GhostButton label="Stop" onPress={() => workoutTimer.stop()} style={{ alignSelf: 'stretch' }} />
        )
      ) : (
        <GhostButton label="Stop timer" tone="danger" onPress={() => workoutTimer.stop()} style={{ alignSelf: 'stretch' }} />
      )}
    </View>
  );
}

/** Pick stopwatch, or countdown + its length. Rendered at the app root by DialogHost. */
function TimerSheet({ initial, onStart }: { initial: number; onStart: (choice: 'stopwatch' | number) => void }) {
  const t = useTheme();
  const [mode, setMode] = useState<'countdown' | 'stopwatch'>('countdown');
  const [sec, setSec] = useState(initial);
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker="Timer" glyph="timer" aside={<Display size={24} tabular>{mode === 'countdown' ? formatDuration(sec) : '0:00'}</Display>} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
        <Chip label="Countdown" active={mode === 'countdown'} accessibilityState={{ selected: mode === 'countdown' }} onPress={() => setMode('countdown')} />
        <Chip label="Stopwatch" active={mode === 'stopwatch'} accessibilityState={{ selected: mode === 'stopwatch' }} onPress={() => setMode('stopwatch')} />
      </View>
      {mode === 'countdown' ? <DurationInput value={sec} onChange={setSec} maxSec={COUNTDOWN_MAX} presets={COUNTDOWN_PRESETS} /> : null}
      <GhostButton
        label="Start"
        tone="accent"
        solid
        disabled={mode === 'countdown' && sec <= 0}
        onPress={() => onStart(mode === 'stopwatch' ? 'stopwatch' : sec)}
      />
    </View>
  );
}
