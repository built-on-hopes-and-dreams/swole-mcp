/**
 * The manual sleep sheet's times (S-1): every time is typed as a clock time, and the night is placed
 * by its waking: woke up on the day shown; a time before falling asleep that reads later on the clock
 * than waking (fell asleep 23:40, woke 07:10) is the evening before. Pure, so the rule is tested once.
 */
import { addDays } from '@swole/shared';
import { atTime, clockText } from '../lifestyle/time';

export interface ManualTimes {
  /** HH:MM each; optional ones are '' when not given. */
  start: string;
  end: string;
  inBed: string;
  outOfBed: string;
  trySleep: string;
}

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * The instants of a manual night that wakes on `day`. A new night takes the phone's zone offset at
 * each time; a saved night being changed keeps its own offsets (`keep`: the times before waking keep
 * its start's, waking and getting up keep its end's).
 */
export function manualInstants(day: string, x: ManualTimes, keep: { startAt: string; endAt: string } | null = null) {
  const end = minutes(x.end);
  // Before waking: later on the clock than waking means the day before.
  const before = (hhmm: string) => atTime(minutes(hhmm) > end ? addDays(day, -1) : day, hhmm, keep?.startAt);
  return {
    startAt: before(x.start),
    endAt: atTime(day, x.end, keep?.endAt),
    inBedAt: x.inBed ? before(x.inBed) : null,
    trySleepAt: x.trySleep ? before(x.trySleep) : null,
    // Getting up comes after waking: earlier on the clock than waking means the next day.
    outOfBedAt: x.outOfBed ? atTime(minutes(x.outOfBed) < end ? addDays(day, 1) : day, x.outOfBed, keep?.endAt) : null,
  };
}

/**
 * The clock times a new night on `day` opens with: the usual ones. While the usual waking is still to come it ends now,
 * and before the usual falling asleep there is no telling when: waking is left to pick.
 */
export function usualNight(day: string, usual: { startMin: number; endMin: number }, now = new Date()): { start: string; end: string } {
  const night = { start: clockText(usual.startMin), end: clockText(usual.endMin) };
  const at = manualInstants(day, { ...night, inBed: '', outOfBed: '', trySleep: '' });
  if (Date.parse(at.endAt) <= now.getTime()) return night;
  const clock = clockText(now.getHours() * 60 + now.getMinutes());
  return { ...night, end: Date.parse(at.startAt) < now.getTime() && clock !== night.start ? clock : '' };
}
