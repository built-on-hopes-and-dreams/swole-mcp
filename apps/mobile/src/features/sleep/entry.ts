/**
 * The manual sleep sheet's times (S-1): every time is typed as a clock time, and the night is placed
 * by its waking: woke up on the day shown; a time before falling asleep that reads later on the clock
 * than waking (fell asleep 23:40, woke 07:10) is the evening before. Pure, so the rule is tested once.
 */
import { addDays } from '@swole/shared';
import { atTime } from '../lifestyle/time';

export interface ManualTimes {
  /** HH:MM each; optional ones are '' when not given. */
  start: string;
  end: string;
  inBed: string;
  outOfBed: string;
  trySleep: string;
}

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** The instants of a manual night that wakes on `day`, with the phone's offset now. */
export function manualInstants(day: string, x: ManualTimes, now: Date) {
  const end = minutes(x.end);
  // Before waking: later on the clock than waking means the day before.
  const before = (hhmm: string) => atTime(minutes(hhmm) > end ? addDays(day, -1) : day, hhmm, now);
  return {
    startAt: before(x.start),
    endAt: atTime(day, x.end, now),
    inBedAt: x.inBed ? before(x.inBed) : null,
    trySleepAt: x.trySleep ? before(x.trySleep) : null,
    // Getting up comes after waking: earlier on the clock than waking means the next day.
    outOfBedAt: x.outOfBed ? atTime(minutes(x.outOfBed) < end ? addDays(day, 1) : day, x.outOfBed, now) : null,
  };
}
