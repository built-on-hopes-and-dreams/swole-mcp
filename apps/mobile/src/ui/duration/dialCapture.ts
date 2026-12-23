/**
 * What a duration dial (react-native-timer-picker wheels) shows right now, step by step, including
 * mid-fling. The library reports a value only when a wheel settles, so a tap outside during a
 * fling used to keep the last settled value. Here each wheel's scroll offset is read as it moves
 * (through the FlatList the picker is given), and `freeze` takes the step showing at that instant:
 * later scroll or settle events can't change it. Pure, unit tested; the popover and DurationInput
 * wire it up.
 */
export type DialUnit = 'hours' | 'minutes' | 'seconds';
export type Hms = Record<DialUnit, number>;
const SEC: Hms = { hours: 3600, minutes: 60, seconds: 1 };

export const splitSec = (sec: number): Hms => ({ hours: Math.floor(sec / 3600), minutes: Math.floor((sec % 3600) / 60), seconds: sec % 60 });

/** A clock time "HH:MM" as seconds into the day, and back: what a clock's wheels count in. */
export const clockSec = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 3600 + Number(hhmm.slice(3, 5)) * 60;
export const secClock = (sec: number): string => {
  const { hours, minutes } = splitSec(sec);
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
};

/**
 * The number centred in a wheel at scroll offset `y`: the picker's rows are `data` (numbers as
 * text, `pad` blank rows at each end), `rowH` tall, and row `round(y / rowH)` is the first visible,
 * so the centred one is `pad` further. Null between lists or on a blank row.
 */
export function valueAtOffset(data: readonly string[], y: number, rowH: number, pad: number): number | null {
  const v = parseInt(data[Math.round(y / rowH) + pad] ?? '', 10);
  return Number.isNaN(v) ? null : v;
}

/**
 * The same for a wheel whose rows aren't plain numbers from 0 (a clock's hours, "10 PM"): its place in
 * the list, which is the hour of the day.
 */
export function rowAtOffset(data: readonly string[], y: number, rowH: number, pad: number): number | null {
  const i = Math.round(y / rowH);
  return data[i + pad] ? i : null;
}

/**
 * Where the wheels go back to when they settle past the longest allowed duration (an hours wheel
 * can show 1:59:55 under a 1-hour max): the max itself, so the wheels show what will be saved.
 * Null when they are within it.
 */
export function wheelsBackTo(d: Hms, maxSec: number): Hms | null {
  const total = d.hours * SEC.hours + d.minutes * SEC.minutes + d.seconds;
  return total > maxSec ? splitSec(maxSec) : null;
}

/** The value to save when the dial closes, or null to save nothing. */
export function toCommit({ before, shown, cleared }: { before: number | undefined; shown: number; cleared: boolean }): number | null {
  if (cleared || shown <= 0) return null;
  return before === shown ? null : shown;
}

/** `units`: the wheels shown, in order (a clock has no seconds); by default what `maxSec` needs. */
export function createDialCapture({
  start,
  maxSec,
  onShow,
  units = maxSec >= 3600 ? ['hours', 'minutes', 'seconds'] : ['minutes', 'seconds'],
}: {
  start: number;
  maxSec: number;
  onShow?: (sec: number) => void;
  units?: readonly DialUnit[];
}) {
  // Wheels are told apart by their row list, which each wheel keeps for its lifetime (memoised
  // in the picker), in the order the picker renders them: hours, minutes, seconds.
  const columns = new WeakMap<readonly string[], DialUnit>();
  let next = 0;
  let settled = splitSec(start);
  const live: Partial<Hms> = {};
  let frozen: number | null = null;
  let last = start;

  const showing = () => Math.min(maxSec, units.reduce((sum, u) => sum + (live[u] ?? settled[u]) * SEC[u], 0));
  const changed = () => {
    const v = showing();
    if (v !== last) {
      last = v;
      onShow?.(v);
    }
  };

  return {
    /** The wheel that owns this row list (claimed in render order on first sight). */
    unitOf(data: readonly string[]): DialUnit | undefined {
      let u = columns.get(data);
      if (!u && next < units.length) {
        u = units[next++]!;
        columns.set(data, u);
      }
      return u;
    },
    /** A wheel moved: `value` is the number now centred in it (valueAtOffset). */
    scrolled(unit: DialUnit | undefined, value: number | null) {
      if (frozen !== null || !unit || value === null) return;
      live[unit] = value;
      changed();
    },
    /** The picker's own value after a wheel settled. */
    settled(d: Hms) {
      if (frozen !== null) return;
      settled = d;
      changed();
    },
    /** Take the step showing now (tap outside, back, close) and ignore everything after. */
    freeze(): number {
      if (frozen === null) frozen = showing();
      return frozen;
    },
    value: () => frozen ?? showing(),
  };
}
