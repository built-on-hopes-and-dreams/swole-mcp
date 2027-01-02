/** What every part of the import shares: ids, text, times, and the list of what was changed or left out. */
import { dateKeyAt, derivedUuid, isoAtOffset, offsetAt, type BodyMeasurement, type Exercise, type MetricId, type Nutrients } from '@swole/shared';
import type { OldMealName, Outcome } from './input.js';

/** What Swole knows that an old account does not. Everything here is an argument, so the same input always gives the same result. */
export interface Setting {
  /** The Swole account it goes to. */
  owner: string;
  /** Where the person trained, as they picked it: SwoleGPT kept no zone on a workout. */
  timeZone: string;
  /** When the export was read, ms. */
  now: number;
  /** Swole's exercise list. */
  exercise(id: string): Target | null;
  /** The ids in that list with this name or other name, in lower case and single spaces. */
  exercisesNamed(name: string): readonly string[];
  /** Swole's food with this SwoleGPT id, its values per 100 g. */
  food(oldId: string): { id: string; revision: number; name: string; values: Nutrients } | null;
  /** Which of the person's meals each of SwoleGPT's four goes in, and when that meal usually is (HH:MM). */
  meals: Readonly<Record<OldMealName, { id: string; usualTime: string | null }>>;
  /** The data source their old weigh-ins are filed under. */
  weightSource: string;
  /** Every weigh-in that is in Swole now, the ones earlier imports made (`already`) too. A day they weighed in in Swole keeps that one. */
  weighIns: readonly BodyMeasurement[];
  /**
   * What earlier imports made, by its id in Swole: for an exercise the exercise as it is now, else null. None of it is made
   * or changed again, whatever has happened to it since in either app; new things are linked to it.
   */
  already: ReadonlyMap<string, Target | null>;
  /** Names of the templates they have in Swole. */
  templateNames: readonly string[];
}

/** Every rule that changes a value or leaves something out, as the person reads it on the review screen. */
export const RULES = {
  draft: 'Drafts stay behind',
  'workout-date': 'Before 1970, or not over yet: a later import brings it once it is',
  'workout-empty': 'No set was ticked, and Swole keeps only sets that were done',
  'exercise-empty': 'No set of it was ticked',
  'no-place': 'Swole has no place for it',
  'column-left': 'Swole has no such column',
  'set-not-done': 'Not ticked',
  'workout-unfinished': 'Never finished in SwoleGPT, so it is kept as finished',
  'workout-end': 'Had no end within a day of its start, so it ends at its last ticked set',
  'set-time': 'Ticked outside the workout or at no known time, so it takes the nearest time in it',
  'number-in-note': 'Swole has no column that holds this number, so it is in the note',
  'own-columns': 'Had no column Swole knows, so it has the exercise’s own',
  'rest-unused': 'Its sets have rests of their own, or it has no sets',
  'rest-hour': 'Rests are an hour at most',
  'name-spaces': 'Extra spaces are taken out',
  'name-cut': 'Too long for a name, so it is shortened',
  'name-empty': 'Had no name, so it has a plain one',
  'name-numbered': 'Another template has this name, so it is numbered',
  'text-mended': 'Had characters that are not text, so they are gone',
  'text-cut': 'Longer than Swole keeps, so its end is left off',
  'template-gone': 'Its template was deleted or never finished, so it has no link to one',
  'routine-gone': 'Its routine didn’t move, so it has no link to one',
  'exercise-by-name': 'Pointed at no exercise, so it was found by its name',
  'exercise-name': 'A template shows the exercise’s own name',
  'exercise-remade': 'The exercise is gone from SwoleGPT, so it was made again from the workout',
  'unit-left': 'Swole has no such unit here, so it shows in your usual one',
  'body-share': 'Saved when the exercise lifted another share of your body: Swole goes by the exercise as it is now',
  'muscles-now': 'Saved with other muscles: Swole goes by the exercise as it is now',
  'muscles-split': 'A wide muscle region is split over the muscles in it',
  'progression-word': 'Swole keeps what the rule did, in a word',
  'body-weight-one': 'Swole keeps one body weight for a workout, the one of its last set',
  'body-weight-left': 'Not between 20 and 400 kg',
  'weight-date': 'Before 1970 or still to come',
  'weight-there': 'You weighed in that day in Swole, and that one stays',
  'routine-dates': 'Has a day before 1970 or more than 10 years ahead',
  'routine-no-days': 'Has no training day',
  'routine-steps': 'Has more than 30 steps, the most Swole plans',
  'routine-open': 'Ends more than 10 years after it starts, so it runs until you end it',
  'routine-zone': 'Its time zone is unknown here, so it uses yours',
  'routine-template': 'Used a template that was deleted or never finished: an empty one holds its place',
  'routine-history': 'Swole keeps the last 3,000 days of a routine’s past, from 1970 on',
  'equipment-other': 'Swole has no such equipment, so it is under Other',
  'category-left': 'Swole has no such category',
  'other-name-left': 'Swole keeps 20 different other names',
  'usual-value-left': 'No such column, or not a value it can hold',
  'usual-sets': 'Usual sets are a whole number from 1 to 20',
  'food-day': 'Before 1970 or still to come',
  'food-time': 'Logged on another day, so it is at that meal’s usual time',
  'food-name': 'Swole’s name for the same food',
  'food-portion': 'The portions add up to a hair more or less than the weight that was saved',
  'food-own': 'Differs from Swole’s food or isn’t there, so it is a food of your own with the values you logged',
  'changed-date': 'Had no possible date of its last change, so it has the import’s',
  ash: 'Swole doesn’t count ash',
} as const;
export type Rule = keyof typeof RULES;

export interface Change {
  rule: Rule;
  kind: 'workout' | 'template' | 'routine' | 'exercise' | 'food entry' | 'meal' | 'weight';
  /** The old record, and where in it. */
  id: string;
  where: string;
  was: unknown;
  /** What it became; null when it was left out. */
  now: unknown;
}

/** Which old record became which of Swole's. */
export interface Origin {
  kind: Change['kind'];
  oldId: string;
  id: string;
}

/** Something no version of SwoleGPT could have written. One of these and nothing is imported. */
export interface Problem {
  /** Where in the account, e.g. "workouts.12.exercises.0.name". */
  path: string;
  message: string;
}

/** Work that stops after each record, so a server can answer others in between (`gently`). */
export type Steps<T> = Generator<void, T, void>;
/** `flatMap` in steps. */
export function* stepwise<T, R>(all: readonly T[], fn: (x: T) => R[]): Steps<R[]> {
  const out: R[] = [];
  for (const x of all) {
    out.push(...fn(x));
    yield;
  }
  return out;
}
/** All of it in one go. */
export function atOnce<T>(steps: Steps<T>): T {
  for (;;) {
    const s = steps.next();
    if (s.done) return s.value;
  }
}
/** All of it, giving way to whatever else the server has to do every 10 ms. */
export async function gently<T>(steps: Steps<T>): Promise<T> {
  let since = performance.now();
  for (;;) {
    const s = steps.next();
    if (s.done) return s.value;
    if (performance.now() - since < 10) continue;
    await new Promise((done) => setImmediate(done));
    since = performance.now();
  }
}

const DAY_MS = 86_400_000;
export const REST_MOST = 3600;

/** A name in lower case and single spaces: how two are compared. */
export const plainName = (s: string) => readable(s).trim().toLowerCase().replace(/\s+/g, ' ');
/** Text a database can hold: no NUL, no half of a character. */
export const readable = (s: string) => s.replace(/\u0000/g, '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD');
/** The first `most` letters, the last of them "…" when some are left off. */
export function shortened(s: string, most: number): string {
  if (s.length <= most) return s;
  return `${s.slice(0, most - 1).replace(/[\uD800-\uDBFF]$/, '').trimEnd()}…`;
}

/** One run of the import: its ids, and what it changed. */
export class Run {
  readonly changes: Change[] = [];
  readonly origins: Origin[] = [];
  readonly account: string;
  readonly to: Setting;
  constructor(account: string, to: Setting) {
    this.account = account;
    this.to = to;
  }

  /** The new id of an old thing: always the same one, so a second import finds what the first made. */
  id(kind: string, ...of: (string | number)[]): string {
    return derivedUuid('swolegpt', JSON.stringify([this.account, kind, ...of]));
  }

  /** Records that an old record becomes `id`. */
  became(kind: Change['kind'], oldId: string, id: string): string {
    this.origins.push({ kind, oldId, id });
    return id;
  }

  /** Notes on one old record. */
  on(kind: Change['kind'], id: string) {
    return (rule: Rule, where: string, was: unknown, now: unknown) => void this.changes.push({ rule, kind, id, where, was, now });
  }

  /** Lists what stays behind of a record, by its OUTCOMES. */
  keptBack(record: object, outcomes: Readonly<Record<string, Outcome>>, note: Note) {
    for (const [field, v] of Object.entries(record)) if (v != null && outcomes[field]?.startsWith('stays')) note('no-place', field, v, null);
  }

  /** `at` as an ISO time at the offset the person's zone had at `offsetAt` (itself, unless given). */
  iso(at: number, offsetOf = at): string {
    return isoAtOffset(new Date(Math.floor(at)).toISOString(), Math.round(offsetAt(offsetOf, this.to.timeZone) / 60_000));
  }

  /** A time something can have happened at: from 1970 to the export. */
  past = (at: number) => at >= 0 && at <= this.to.now;

  /** The time a record says it was changed, or the export's when it can't have been. */
  changedAt(at: number | null | undefined, note?: Note): string {
    const possible = at != null && this.past(at);
    const changed = new Date(Math.floor(possible ? at : this.to.now)).toISOString();
    if (!possible) note?.('changed-date', 'updatedAt', at ?? null, changed);
    return changed;
  }

  /** The person's day of the export. */
  get today() {
    return dateKeyAt(this.to.now, this.to.timeZone);
  }
  /** The last day a plan may reach: ten years on. */
  get horizon() {
    return dateKeyAt(this.to.now + 3653 * DAY_MS, this.to.timeZone);
  }
}
export type Note = ReturnType<Run['on']>;

/** A name of at most `most` letters; `plain` when it has none. */
export function nameOf(s: string, most: number, plain: string, note: Note, where: string): string {
  const whole = readable(s).trim();
  if (readable(s) !== s) note('text-mended', where, s, whole);
  if (whole === '') {
    note('name-empty', where, s, plain);
    return plain;
  }
  const name = shortened(whole, most);
  if (name !== whole) note('name-cut', where, s, name);
  else if (readable(s) === s && name !== s) note('name-spaces', where, s, name);
  return name;
}

export function textOf(s: string | null | undefined, most: number, note: Note, where: string): string {
  const whole = readable(s ?? '');
  if (whole !== (s ?? '')) note('text-mended', where, s, whole);
  const text = shortened(whole, most);
  if (text !== whole) note('text-cut', where, whole, text);
  return text;
}

export function restOf(seconds: number | null | undefined, note: Note, where: string): number | null {
  if (seconds == null) return null;
  if (seconds <= REST_MOST) return seconds;
  note('rest-hour', where, seconds, REST_MOST);
  return REST_MOST;
}

/** An exercise as the import needs it: Swole's own, or one of the person's as it will be. */
export interface Target {
  id: string;
  name: string;
  metrics: readonly MetricId[];
  setTypes: Exercise['setTypes'];
  bodyFraction: number;
  muscles: Exercise['muscles'];
}
