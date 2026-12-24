import { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useStore } from 'zustand';
import { setLabels, setName, type Timer } from '@swole/shared';
import { formatElapsed, formatElapsedMs, useNow } from '../../lib/useNow';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { DurationInput } from '../../ui/duration/DurationInput';
import { formatDuration } from '../../ui/duration/format';
import { NavList, NavRow } from '../../ui/NavRow';
import { ProgressFrame } from '../../ui/ProgressFrame';
import { SheetTitle } from '../../ui/SheetTitle';
import { TextButton } from '../../ui/TextButton';
import { Body, Display, Label } from '../../ui/Text';
import type { ActiveWorkoutStore } from './active';
import { finishTimedSet } from './setTiming';
import { useWorkoutTimer, workoutTimer } from './timer';
import { startsAt, type SetRef, type TimerRun } from './timerRun';
import { timerLine, useVoice } from './timers';
import { useTimerRing } from './useTimerRing';

/**
 * The workout timer's sheets (ADR 0009, 0071). They render at the app root (DialogHost), so the timers and
 * the workout come in as props.
 */
type Close = (after?: () => void) => void;

const COUNTDOWN_PRESETS = [60, 120, 180, 300, 600] as const;
const COUNTDOWN_MAX = 2 * 3600;

/**
 * Where the timer's seconds turn over: a running stopwatch's start, a countdown's end. A stopped
 * stopwatch, or no timer, holds still: no re-renders.
 */
export const clockAnchor = (run: TimerRun | null) => (!run ? null : run.mode === 'countdown' ? run.endsAt : run.pausedAt == null ? run.since : null);

/** What a timer shows right now: text, colour, finished. Shared by the button and the live sheet. */
export function timerView(run: TimerRun | null, now: number, t: ReturnType<typeof useTheme>) {
  const lead = run && !(run.mode === 'stopwatch' && run.pausedAt != null) ? Math.ceil((startsAt(run) - now) / 1000) : 0;
  const ready = lead > 0;
  const remaining = run?.mode === 'countdown' ? Math.ceil((run.endsAt - now) / 1000) : null;
  const finished = remaining !== null && remaining <= 0;
  const prefix = ready ? 'Ready ' : run?.mode === 'countdown' && run.rest ? 'Rest ' : '';
  const paused = run?.mode === 'stopwatch' && run.pausedAt != null;
  const text = !run
    ? 'Timer'
    : ready
      ? formatDuration(lead)
      : run.mode === 'stopwatch'
        ? paused
          ? formatElapsedMs(run.pausedAt! - run.since) // stopped: exact to the millisecond
          : formatElapsed(now - run.since)
        : finished
          ? 'Done'
          : formatDuration(remaining!);
  const color = finished ? t.colors.success : paused || !run ? t.colors.ink : t.colors.accent;
  return { remaining, finished, paused, ready, prefix, text, color };
}

const STEPS = [5, 10, 30] as const;

/** "Plank, set 2": the set a run times. */
function useSetTitle(active: ActiveWorkoutStore, set: SetRef | undefined): string | null {
  const e = useStore(active, (s) => (set ? s.workout?.exercises.find((x) => x.id === set.exerciseId) : undefined));
  const at = e?.sets.findIndex((s) => s.id === set!.setId) ?? -1;
  return e && at >= 0 ? `${e.name}, ${setName(e.sets[at]!.type, setLabels(e.sets)[at]!).toLowerCase()}` : null;
}

/**
 * The running timer, big: ring + readout, +/- seconds on a countdown, stop. One that times a set stops by
 * writing its time into it. Closes when it ends, or turns into another timer (the rest after that set).
 */
export function LiveTimerSheet({ workoutId, active, onClose }: { workoutId: string; active: ActiveWorkoutStore; onClose: () => void }) {
  const t = useTheme();
  const now0 = useWorkoutTimer(workoutId);
  const [timing] = useState(now0?.set?.setId ?? null);
  // The rest after the timed set is another timer: this sheet is over, and keeps what it showed while it slides away.
  const over = !now0 || (now0.set?.setId ?? null) !== timing;
  const last = useRef(now0);
  if (!over) last.current = now0;
  const run = last.current;
  const now = useNow(1000, over ? null : clockAnchor(run));
  const ring = useTimerRing(run);
  const v = timerView(run, now, t);
  const title = useSetTitle(active, run?.set);
  const closed = useRef(false);
  useEffect(() => {
    if (over && !closed.current) {
      closed.current = true;
      onClose();
    }
  }, [over, onClose]);
  const countdown = run?.mode === 'countdown' && !v.finished;
  const kicker = !run ? 'Timer' : run.set ? 'Timing a set' : run.mode === 'stopwatch' ? 'Stopwatch' : run.rest ? 'Rest' : 'Countdown';
  const goal = run?.mode === 'stopwatch' ? run.goalSec : undefined;
  const under = v.ready ? 'Get into place' : v.paused ? 'Stopped' : goal ? `Goal ${formatDuration(goal)}` : null;

  return (
    <View style={{ gap: t.space.lg, alignItems: 'center' }}>
      <View style={{ alignSelf: 'stretch' }}>
        <SheetTitle kicker={kicker} glyph={run?.set ? 'stopwatch' : 'timer'} title={title ?? undefined} />
      </View>
      <ProgressFrame progress={ring.progress} base={ring.lapped} color={v.color} trackColor={t.colors.line} radius={110} stroke={6} gap={0}>
        <View style={{ width: 220, height: 220, alignItems: 'center', justifyContent: 'center' }}>
          <Display size={v.text.length > 8 ? 36 : v.text.length > 5 ? 44 : 56} tabular style={{ color: v.finished ? v.color : t.colors.ink }}>
            {v.text}
          </Display>
          {under ? <Label tone={v.ready ? 'accent' : 'muted'}>{under}</Label> : null}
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
      {run?.set ? (
        <View style={{ flexDirection: 'row', gap: t.space.sm, alignSelf: 'stretch' }}>
          <GhostButton label="Discard" onPress={() => workoutTimer.reset()} style={{ flex: 1 }} />
          <GhostButton label="Stop and log" tone="accent" solid disabled={v.ready} onPress={() => finishTimedSet(active)} style={{ flex: 2 }} />
        </View>
      ) : run?.mode === 'stopwatch' ? (
        v.paused ? (
          <View style={{ flexDirection: 'row', gap: t.space.sm, alignSelf: 'stretch' }}>
            <GhostButton label="Reset" tone="danger" onPress={() => workoutTimer.reset()} style={{ flex: 1 }} />
            <GhostButton label="Continue" tone="accent" solid onPress={() => workoutTimer.resume()} style={{ flex: 1 }} />
          </View>
        ) : (
          <GhostButton label="Stop" onPress={() => (v.ready ? workoutTimer.reset() : workoutTimer.stop())} style={{ alignSelf: 'stretch' }} />
        )
      ) : (
        <GhostButton label="Stop timer" tone="danger" onPress={() => workoutTimer.stop()} style={{ alignSelf: 'stretch' }} />
      )}
    </View>
  );
}

/** Said where a timer is chosen or made, when this phone can't speak its words offline. */
export function VoiceNote() {
  if (useVoice() !== 'none') return null;
  return <Body tone="muted">This phone has no English voice for use without internet, so timers beep but don’t speak. Add one in the phone’s text-to-speech settings.</Body>;
}

const editTimers = (close: Close) => close(() => router.push('/workout/timers'));

/** Pick stopwatch, countdown + its length, or one of the user's own timers. */
export function TimerSheet({ initial, timers, onStart, close }: { initial: number; timers: readonly Timer[]; onStart: (choice: 'stopwatch' | number | Timer) => void; close: Close }) {
  const t = useTheme();
  const [mode, setMode] = useState<'countdown' | 'stopwatch' | 'mine'>('countdown');
  const [sec, setSec] = useState(initial);
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker="Timer" glyph="timer" aside={mode === 'mine' ? undefined : <Display size={24} tabular>{mode === 'countdown' ? formatDuration(sec) : '0:00'}</Display>} title={mode === 'mine' ? 'Timers that speak' : undefined} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
        <Chip label="Countdown" active={mode === 'countdown'} accessibilityState={{ selected: mode === 'countdown' }} onPress={() => setMode('countdown')} />
        <Chip label="Stopwatch" active={mode === 'stopwatch'} accessibilityState={{ selected: mode === 'stopwatch' }} onPress={() => setMode('stopwatch')} />
        <Chip label="My timers" glyph="voice" active={mode === 'mine'} accessibilityState={{ selected: mode === 'mine' }} onPress={() => setMode('mine')} />
      </View>
      {mode === 'countdown' ? <DurationInput value={sec} onChange={setSec} maxSec={COUNTDOWN_MAX} presets={COUNTDOWN_PRESETS} /> : null}
      {mode === 'mine' ? (
        <>
          <VoiceNote />
          {timers.length ? (
            <NavList>
              {timers.map((x) => (
                <NavRow key={x.id} label={timerLine(x)} value={x.name} onPress={() => onStart(x)} />
              ))}
            </NavList>
          ) : (
            <Body tone="muted">Make a stopwatch or countdown that says the time aloud while you hold or carry.</Body>
          )}
          <TextButton label={timers.length ? 'Edit timers' : 'Make a timer'} glyph={timers.length ? 'note' : 'plus'} onPress={() => editTimers(close)} />
        </>
      ) : (
        <GhostButton label="Start" tone="accent" solid disabled={mode === 'countdown' && sec <= 0} onPress={() => onStart(mode === 'stopwatch' ? 'stopwatch' : sec)} />
      )}
    </View>
  );
}

type Starter = Omit<Timer, 'id' | 'createdAt' | 'updatedAt'>;

/** What to time an exercise's sets with, asked once: the timer picked is its timer from then on. */
export function SetTimerSheet({ name, timers, starters, onPick, close }: { name: string; timers: readonly Timer[]; starters: readonly Starter[]; onPick: (choice: 'stopwatch' | Timer | Starter) => void; close: Close }) {
  const t = useTheme();
  const pick = (choice: 'stopwatch' | Timer | Starter) => close(() => onPick(choice));
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker="Time your sets" glyph="stopwatch" title={name} />
      <Label>The timer you pick times this exercise from now on. Its settings hold it.</Label>
      <VoiceNote />
      <NavList>
        {timers.map((x) => (
          <NavRow key={x.id} label={timerLine(x)} value={x.name} onPress={() => pick(x)} />
        ))}
        {starters.map((x) => (
          <NavRow key={x.name} label={`Ready-made · ${timerLine(x)}`} value={x.name} onPress={() => pick(x)} />
        ))}
        <NavRow label="Counts up in silence, just this once" value="Plain stopwatch" onPress={() => pick('stopwatch')} />
      </NavList>
      <TextButton label="Edit timers" glyph="note" onPress={() => editTimers(close)} />
    </View>
  );
}
