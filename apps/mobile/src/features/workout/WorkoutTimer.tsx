import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { formatElapsed, formatElapsedMs, useNow } from '../../lib/useNow';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { useDialog } from '../../ui/dialog/DialogHost';
import { DurationInput } from '../../ui/duration/DurationInput';
import { formatDuration } from '../../ui/duration/format';
import { Display, Label } from '../../ui/Text';
import { ProgressFrame } from '../../ui/ProgressFrame';
import { useWorkoutTimer, workoutTimer, type TimerRun } from './timer';
import { useTimerRing } from './useTimerRing';

const COUNTDOWN_PRESETS = [60, 120, 180, 300, 600] as const;
const COUNTDOWN_MAX = 2 * 3600;

/**
 * Header timer. Idle: tap to choose stopwatch or countdown (any length, on the duration wheels).
 * Running: a ring around the button tracks it (countdown: one turn to zero; stopwatch: one turn
 * a minute); tap opens the live timer (big readout, +/- seconds, stop). Ticking a set with a rest
 * starts the same timer.
 */
/** Ring stroke + gap around the button: the frame adds this on every side. */
const RING = 4;

export function WorkoutTimer({ workoutId, height = 38 }: { workoutId: string; /** Outer height, ring included; fixed in every state. */ height?: number }) {
  const t = useTheme();
  const dialog = useDialog();
  const run = useWorkoutTimer(workoutId);
  const [lastCountdown, setLastCountdown] = useState(90);
  const now = useNow(250, ticking(run));
  const ring = useTimerRing(run);
  const v = timerView(run, now, t);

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

  return (
    <ProgressFrame progress={ring.progress} base={ring.lapped} color={v.color} trackColor={t.colors.line} radius={t.radius.sm} gap={RING - 2} stroke={2} style={{ height }}>
      {/* The ring's track is the outline in every state, so the outer size never changes. */}
      <Pressable
        onPress={run ? live : choose}
        accessibilityRole="button"
        accessibilityLabel={run ? `Open timer, ${v.text}` : 'Start a timer'}
        hitSlop={8}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          height: height - 2 * RING,
          paddingHorizontal: 10,
          borderRadius: t.radius.sm,
          backgroundColor: pressed ? t.colors.surface : 'transparent',
        })}
      >
        <Glyph name="timer" size={16} color={v.color} />
        <Label style={{ color: v.color, fontVariant: ['tabular-nums'] }}>{v.finished ? v.text : v.prefix + v.text}</Label>
      </Pressable>
    </ProgressFrame>
  );
}

/** A stopped stopwatch holds still: no re-renders. */
const ticking = (run: TimerRun | null) => run !== null && !(run.mode === 'stopwatch' && run.pausedAt != null);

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
  const now = useNow(250, ticking(run));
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
      <Label style={{ alignSelf: 'flex-start' }}>{title}</Label>
      <ProgressFrame progress={ring.progress} base={ring.lapped} color={v.color} trackColor={t.colors.line} radius={110} stroke={6} gap={0}>
        <View style={{ width: 220, height: 220, alignItems: 'center', justifyContent: 'center' }}>
          <Display size={v.text.length > 8 ? 36 : v.text.length > 5 ? 44 : 56} style={{ color: v.finished ? v.color : t.colors.ink, fontVariant: ['tabular-nums'] }}>
            {v.text}
          </Display>
          {v.paused ? <Label>Stopped</Label> : null}
        </View>
      </ProgressFrame>
      {countdown ? (
        <View style={{ gap: t.space.sm, alignSelf: 'stretch' }}>
          {[1, -1].map((sign) => (
            <View key={sign} style={{ flexDirection: 'row', gap: t.space.sm, justifyContent: 'center' }}>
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
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <Label>Timer</Label>
        <Display size={24} style={{ fontVariant: ['tabular-nums'] }}>{mode === 'countdown' ? formatDuration(sec) : '0:00'}</Display>
      </View>
      <View style={{ flexDirection: 'row', gap: t.space.sm }}>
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
