/**
 * Timers that speak (ADR 0071): a stopwatch or a countdown the user set up once, with the moments to
 * say the time at. What to say and when is worked out here, once; the phone's native side only plays it.
 */
import { z } from 'zod';
import { textInput } from './db/limits.ts';

export const TIMER_MAX_SEC = 7200;
export const TIMER_LEAD_MAX_SEC = 60;
export const TIMER_COUNT_MAX_SEC = 10;
export const TIMER_EVERY_SEC = { min: 5, max: 600 };
export const TIMER_CHECKPOINTS_MAX = 30;

export const timerSchema = z
  .object({
    id: z.uuid(),
    name: textInput('timer_presets', 'name', { trim: true }).min(1),
    /** up: a stopwatch; down: a countdown. */
    direction: z.enum(['up', 'down']),
    /** down: how long. up: the goal, null = none. */
    durationSec: z.number().int().min(1).max(TIMER_MAX_SEC).nullable(),
    /** Time to get into place before it starts. */
    leadSec: z.number().int().min(0).max(TIMER_LEAD_MAX_SEC).default(0),
    /** Says the time every so often; null = only at the checkpoints. */
    everySec: z.number().int().min(TIMER_EVERY_SEC.min, `At least ${TIMER_EVERY_SEC.min} seconds`).max(TIMER_EVERY_SEC.max).nullable().default(null),
    /** Says the last seconds one by one; 0 = no. */
    countdownSec: z.number().int().min(0).max(TIMER_COUNT_MAX_SEC).default(0),
    /** up: time done; down: time left. `say` is added after the time. */
    checkpoints: z
      .array(z.object({ atSec: z.number().int().min(1).max(TIMER_MAX_SEC), say: textInput('timer_checkpoints', 'say', { trim: true }).default('') }))
      .max(TIMER_CHECKPOINTS_MAX)
      .default([]),
    createdAt: z.iso.datetime({ offset: true }),
    updatedAt: z.iso.datetime({ offset: true }),
  })
  .superRefine((t, ctx) => {
    if (t.direction === 'down' && t.durationSec === null) ctx.addIssue({ code: 'custom', path: ['durationSec'], message: 'A countdown needs a length' });
    const seen = new Set<number>();
    t.checkpoints.forEach((c, i) => {
      if (seen.has(c.atSec)) ctx.addIssue({ code: 'custom', path: ['checkpoints', i, 'atSec'], message: 'Two checkpoints at the same time' });
      seen.add(c.atSec);
      if (t.direction === 'down' && c.atSec <= BEEPS_SEC) ctx.addIssue({ code: 'custom', path: ['checkpoints', i, 'atSec'], message: `Beeps take the last ${BEEPS_SEC} seconds` });
      if (t.direction === 'down' && t.durationSec !== null && c.atSec >= t.durationSec) ctx.addIssue({ code: 'custom', path: ['checkpoints', i, 'atSec'], message: 'It is before the countdown starts' });
    });
  });
export type Timer = z.infer<typeof timerSchema>;
export type TimerVoice = Pick<Timer, 'direction' | 'everySec' | 'countdownSec' | 'checkpoints'>;

/** "1 minute 56 seconds", "10 seconds": a time as it is said. */
export function spokenTime(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const part = (n: number, unit: string) => (n ? `${n} ${unit}${n === 1 ? '' : 's'}` : '');
  return [part(Math.floor(s / 3600), 'hour'), part(Math.floor((s % 3600) / 60), 'minute'), part(s % 60, 'second')].filter(Boolean).join(' ') || '0 seconds';
}

/** One thing to say. `atSec` counts as the timer does: time done going up, time left going down. */
export interface Cue {
  atSec: number;
  text: string;
}

/** The last seconds the beeps take (three short, one long at the end): nothing is said over them. */
export const BEEPS_SEC = 3;
/** The end's long tone is this long, so words about reaching it come just after. */
const AFTER_TONE_SEC = 1;
/** A stopwatch without a goal goes on speaking this long. */
const OPEN_SEC = 3600;

/**
 * Everything a timer says while it runs, in the order it is said. `totalSec`: this run's own length or
 * goal (a set's target), else the timer's.
 */
export function cuesOf(t: TimerVoice, totalSec: number | null): Cue[] {
  const say = new Map<number, string>();
  const down = t.direction === 'down';
  const last = totalSec ?? OPEN_SEC;
  // Going down, the time left is also the time to the end; going up to a goal, the end is the goal.
  const toEnd = (at: number) => (down ? at : totalSec === null ? Infinity : totalSec - at);
  const quiet = Math.max(BEEPS_SEC, t.countdownSec);
  // Nothing over the end's beeps, the last seconds, or the words that follow the goal.
  const clear = (at: number, from = quiet) => toEnd(at) > from || (!down && toEnd(at) < -BEEPS_SEC);
  if (t.everySec) for (let at = t.everySec; at < (down ? last : totalSec === null ? OPEN_SEC + 1 : totalSec + OPEN_SEC); at += t.everySec) if (clear(at)) say.set(at, spokenTime(at));
  if (totalSec !== null) for (let left = t.countdownSec; left > BEEPS_SEC; left--) if (left < last) say.set(down ? left : totalSec - left, String(left));
  // The user's own words are said even in the last seconds.
  for (const c of t.checkpoints) if ((!down || c.atSec < last) && clear(c.atSec, c.say ? BEEPS_SEC : quiet)) say.set(c.atSec, c.say ? `${spokenTime(c.atSec)}. ${c.say}` : spokenTime(c.atSec));
  if (totalSec !== null) {
    if (!down) say.set(totalSec + AFTER_TONE_SEC, `${spokenTime(totalSec)}. Goal reached`);
  }
  const cues = [...say].map(([atSec, text]) => ({ atSec, text }));
  return cues.sort((a, b) => (down ? b.atSec - a.atSec : a.atSec - b.atSec));
}

/** Ready-made timers to begin from: nothing is saved until one is added. */
export const TIMER_STARTERS: readonly Omit<Timer, 'id' | 'createdAt' | 'updatedAt'>[] = [
  { name: 'Plank', direction: 'up', durationSec: null, leadSec: 5, everySec: 10, countdownSec: 0, checkpoints: [] },
  { name: 'Carry', direction: 'up', durationSec: 60, leadSec: 5, everySec: 15, countdownSec: 5, checkpoints: [{ atSec: 50, say: 'Keep going' }] },
  { name: '2 minute hold', direction: 'down', durationSec: 120, leadSec: 5, everySec: 30, countdownSec: 10, checkpoints: [] },
];
