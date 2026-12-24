import { cuesOf, type Timer, type TimerVoice } from '@swole/shared';

/**
 * What a running timer is (ADR 0009, 0071), and everything it plays, worked out once from it. Pure, so
 * it is tested in Node; `timer.ts` holds the one that runs and hands its sounds to the phone.
 */

/** A set of the running workout: the exercise it stands in (its instance), and the set. */
export interface SetRef {
  exerciseId: string;
  setId: string;
}

interface Running {
  workoutId: string;
  /** Speaks while it runs: a saved timer's voice. */
  voice?: TimerVoice;
  /** The set it times: its time is written there when it stops. */
  set?: SetRef;
}

export type TimerRun =
  /**
   * Elapsed = (pausedAt ?? now) − since. Stop pauses (time kept); resume shifts `since`; reset clears.
   * `since` lies ahead while the user gets into place.
   */
  | (Running & { mode: 'stopwatch'; since: number; pausedAt?: number; /** Said when it is reached; the clock goes on. */ goalSec?: number })
  | (Running & {
      mode: 'countdown';
      endsAt: number;
      /** It starts at endsAt − total; that lies ahead while the user gets into place. */
      total: number;
      /** Set when it is the rest after a ticked set. */
      rest?: SetRef;
      /** The rest that follows the set it times: its end beeps too with the phone locked, before the app can write the set down. */
      thenRestSec?: number;
    });

/** When its time starts to count (after the seconds to get into place). */
export const startsAt = (r: TimerRun): number => (r.mode === 'stopwatch' ? r.since : r.endsAt - r.total * 1000);

/** Seconds of the set it has timed by `now`, whole; none before it started. */
export function timedSec(r: TimerRun, now: number): number {
  const until = r.mode === 'countdown' ? Math.min(now, r.endsAt) : (r.pausedAt ?? now);
  return Math.max(0, Math.floor((until - startsAt(r)) / 1000));
}

/** What the phone plays: `beeps`, the moments the long tone lands on, and `cues`, what to say when. Epoch ms. */
export interface RunSounds {
  beeps: number[];
  cues: { at: number; say: string }[];
}

/** Everything still to be played of a run; null = nothing (it is stopped, or has nothing to say). */
export function soundsOf(r: TimerRun, now: number): RunSounds | null {
  if (r.mode === 'stopwatch' && r.pausedAt != null) return null;
  const start = startsAt(r);
  const total = r.mode === 'countdown' ? r.total : (r.goalSec ?? null);
  const at = (sec: number) => (r.mode === 'countdown' ? r.endsAt - sec * 1000 : start + sec * 1000);
  const beeps = [start, ...(total === null ? [] : [start + total * 1000]), ...(r.mode === 'countdown' && r.thenRestSec ? [r.endsAt + r.thenRestSec * 1000] : [])].filter((ms) => ms > now);
  const cues = r.voice ? cuesOf(r.voice, total).map((c) => ({ at: at(c.atSec), say: c.text })).filter((c) => c.at > now) : [];
  return beeps.length || cues.length ? { beeps, cues } : null;
}

/** What a saved timer brings to a run; `targetSec`: the timed set's own target, which counts before the timer's length. */
export function runFrom(t: Pick<Timer, 'direction' | 'durationSec' | 'leadSec' | 'everySec' | 'countdownSec' | 'checkpoints'>, o: { workoutId: string; now: number; targetSec?: number | null; set?: SetRef; thenRestSec?: number | null }): TimerRun {
  const start = o.now + t.leadSec * 1000;
  const total = o.targetSec || t.durationSec;
  const base = { workoutId: o.workoutId, voice: { direction: t.direction, everySec: t.everySec, countdownSec: t.countdownSec, checkpoints: t.checkpoints }, ...(o.set ? { set: o.set } : {}) };
  if (t.direction === 'up') return { ...base, mode: 'stopwatch', since: start, ...(total ? { goalSec: total } : {}) };
  return { ...base, mode: 'countdown', endsAt: start + total! * 1000, total: total!, ...(o.thenRestSec ? { thenRestSec: o.thenRestSec } : {}) };
}
