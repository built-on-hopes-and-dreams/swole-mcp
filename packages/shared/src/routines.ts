/**
 * Workout routines (docs/decisions/0025-routines-and-notifications.md).
 *
 * A routine lays templates onto days: on fixed weekdays ("Mon Push, Wed Pull, Fri Legs") or as a
 * rotation that walks a list on the training days ("Push, Pull, Legs, again"). Each planned
 * workout has a number (its occurrence) that never changes, so a workout started for it points at
 * it with `{ routineId, occurrence }` however the plan moves. What happened is worked out, never
 * stored: the finished workouts that point at a routine say which occurrences are done, and
 * `resolveRoutine` lays the rest onto days under the routine's missed-workout rule.
 *
 * Everything here is pure: today, the time zone's day and the finished workouts come in.
 */
import { z } from 'zod';
import { addDays, dateKeyAt, dateKeySchema, epochAt, minuteOfDay, timeZoneSchema, weekdayOf, WEEKDAYS, type DateKey, type Weekday } from './calendar.ts';
import { textInput } from './db/limits.ts';

const isoTime = z.iso.datetime({ offset: true });
const weekdaySchema = z.enum(WEEKDAYS);

/** Templates in one rotation, round and round: a longer list is a mistake, not a plan. */
export const ROTATION_STEPS_MAX = 30;

export const routineScheduleSchema = z.discriminatedUnion('kind', [
  /** A template on each chosen weekday. */
  z.object({ kind: z.literal('weekly'), days: z.partialRecord(weekdaySchema, z.uuid()) }),
  /** The templates in `sequence`, one after another, on the chosen weekdays, round and round. */
  z.object({ kind: z.literal('rotation'), days: z.array(weekdaySchema).max(WEEKDAYS.length), sequence: z.array(z.uuid()).max(ROTATION_STEPS_MAX) }),
]);
export type RoutineSchedule = z.infer<typeof routineScheduleSchema>;

/**
 * What a training day that passes without its workout does to the rest:
 * - skip: nothing moves. That workout is skipped; the next day has its own.
 * - carry: the workout waits for the next training day and the rest move back one. What no longer
 *   fits before the end date drops off.
 * - carry-extend: as carry, but the routine runs past its end date until every workout is done.
 */
export const MISSED_POLICIES = ['skip', 'carry', 'carry-extend'] as const;
export type MissedPolicy = (typeof MISSED_POLICIES)[number];

export const routineHistoryEntrySchema = z.object({
  date: dateKeySchema,
  templateId: z.uuid(),
  status: z.enum(['done', 'missed', 'skipped']),
});
export type RoutineHistoryEntry = z.infer<typeof routineHistoryEntrySchema>;

export const routineSchema = z
  .object({
    id: z.uuid(),
    name: textInput('routines', 'name', { trim: true }),
    note: textInput('routines', 'note').default(''),
    schedule: routineScheduleSchema,
    missedPolicy: z.enum(MISSED_POLICIES).default('skip'),
    startDate: dateKeySchema,
    /** Last day (inclusive). Null: it runs until you end it. */
    endDate: dateKeySchema.nullable().default(null),
    /** Days are counted in this zone, where the routine was made (moving zones doesn't move a day). */
    timeZone: timeZoneSchema,
    /** "HH:MM" in the routine's zone on each training day; null = no reminder. */
    reminder: z
      .object({ time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) })
      .nullable()
      .default(null),
    /**
     * Set when the plan was edited after the routine started: the new plan counts its workouts
     * from this day, and what happened before it is kept in `history`.
     */
    planFrom: dateKeySchema.nullable().default(null),
    history: z.array(routineHistoryEntrySchema).max(3000).default([]),
    /** Ended by hand before its end date (or an open routine): no workouts or reminders after it. */
    endedAt: isoTime.nullable().default(null),
    createdAt: isoTime,
    /** Last local edit; last-write-wins key for sync. */
    updatedAt: isoTime,
  })
  .superRefine((r, ctx) => {
    if (r.endDate != null && r.endDate < r.startDate) ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'ends before it starts' });
  });
export type Routine = z.infer<typeof routineSchema>;

/** Points a workout at the planned workout it was started for. */
export const scheduledRefSchema = z.object({ routineId: z.uuid(), occurrence: z.number().int().min(0).max(100_000) });
export type ScheduledRef = z.infer<typeof scheduledRefSchema>;

/** Why a routine can't be saved yet, or null. */
export function routineProblem(
  r: Pick<Routine, 'name' | 'schedule' | 'startDate' | 'endDate'> & { missedPolicy?: MissedPolicy },
): 'no-name' | 'no-days' | 'no-templates' | 'ends-before-start' | 'open-carry-extend' | null {
  if (!r.name.trim()) return 'no-name';
  if (r.schedule.kind === 'weekly' && Object.values(r.schedule.days).filter(Boolean).length === 0) return 'no-days';
  if (r.schedule.kind === 'rotation') {
    if (r.schedule.days.length === 0) return 'no-days';
    if (r.schedule.sequence.length === 0) return 'no-templates';
  }
  if (r.endDate != null && r.endDate < r.startDate) return 'ends-before-start';
  // Pushing the end date back needs an end date to push.
  if (r.missedPolicy === 'carry-extend' && r.endDate == null) return 'open-carry-extend';
  return null;
}

/** Templates a routine uses, each once, in the order they first appear. */
export function routineTemplateIds(r: Pick<Routine, 'schedule'>): string[] {
  const s = r.schedule;
  const ids = s.kind === 'weekly' ? WEEKDAYS.map((d) => s.days[d]) : s.sequence;
  return [...new Set(ids.filter((x): x is string => !!x))];
}

/** The weekdays it trains on, Monday first. */
export function trainingDays(r: Pick<Routine, 'schedule'>): Weekday[] {
  const s = r.schedule;
  return WEEKDAYS.filter((d) => (s.kind === 'weekly' ? !!s.days[d] : s.days.includes(d)));
}

// ── laying workouts onto days ─────────────────────────────────────────────────

export type OccurrenceStatus = 'done' | 'missed' | 'due' | 'upcoming' | 'dropped';

export interface Occurrence {
  occurrence: number;
  templateId: string;
  /** The day it lands on (or was done); null when it dropped off the end. */
  date: DateKey | null;
  status: OccurrenceStatus;
}

/** A training day that passed with its workout not done, under carry: that workout moved on. */
export interface MissedDay {
  date: DateKey;
  occurrence: number;
  templateId: string;
}

export interface ResolvedRoutine {
  occurrences: Occurrence[];
  missed: MissedDay[];
}

/** Occurrence → the day (routine's zone) it was done for the first time. */
export type DoneOccurrences = ReadonlyMap<number, DateKey>;

/** How far an open routine (no end date) is laid out past today. */
export const OPEN_HORIZON_DAYS = 120;
/** carry-extend stops looking this many days (about three years) past today, whatever is left. */
const EXTEND_LIMIT_DAYS = 1100;

/** The day the current plan counts from: its start, or the day an edit took effect. */
function planStart(r: Routine): DateKey {
  return r.planFrom != null && r.planFrom > r.startDate ? r.planFrom : r.startDate;
}

/** The day it was ended by hand, in its zone, or null. */
function endedOn(r: Routine): DateKey | null {
  return r.endedAt ? dateKeyAt(Date.parse(r.endedAt), r.timeZone) : null;
}

/** The last day the plan covers, as of `today`. An ended routine stops the day it was ended. */
function lastDay(r: Routine, today: DateKey): DateKey {
  const from = planStart(r);
  const open = addDays(today > from ? today : from, OPEN_HORIZON_DAYS);
  const end = r.endDate ?? open;
  const stopped = endedOn(r);
  return stopped && stopped < end ? stopped : end;
}

function templateOn(r: Routine, day: DateKey, index: number): string | null {
  const s = r.schedule;
  const wd = weekdayOf(day);
  if (s.kind === 'weekly') return s.days[wd] ?? null;
  return s.days.includes(wd) && s.sequence.length ? s.sequence[index % s.sequence.length]! : null;
}

/** The planned templates in order: one per training day from the plan's first day to its last. */
function plannedTemplates(r: Routine, from: DateKey, last: DateKey): string[] {
  const out: string[] = [];
  for (let d = from; d <= last; d = addDays(d, 1)) {
    const t = templateOn(r, d, out.length);
    if (t) out.push(t);
  }
  return out;
}

const statusOn = (date: DateKey, today: DateKey): OccurrenceStatus => (date < today ? 'missed' : date === today ? 'due' : 'upcoming');

/**
 * The routine's workouts laid onto days as of `today` (a day in its zone). `done` holds the
 * occurrences done, with the day each was first done.
 *
 * - skip: workout n stays on training day n. One not done by its day is missed (shown as skipped).
 * - carry / carry-extend: a training day that passes with nothing done keeps that workout waiting
 *   (a MissedDay) and the rest move back one training day. A workout done takes the day it was
 *   done on, so doing one late or early moves the ones after it.
 * An open routine (no end date) is laid out OPEN_HORIZON_DAYS past today and nothing drops off.
 */
export function resolveRoutine(r: Routine, done: DoneOccurrences, today: DateKey): ResolvedRoutine {
  const from = planStart(r);
  const counted = from === r.startDate ? done : new Map([...done].filter(([, day]) => day >= from));
  const last = lastDay(r, today);
  const planned = plannedTemplates(r, from, last);
  const occurrences: Occurrence[] = [];
  const missed: MissedDay[] = [];
  const open = r.endDate == null && r.endedAt == null;

  if (r.missedPolicy === 'skip') {
    let n = 0;
    for (let d = from; n < planned.length; d = addDays(d, 1)) {
      if (!templateOn(r, d, n)) continue;
      occurrences.push({ occurrence: n, templateId: planned[n]!, date: d, status: counted.has(n) ? 'done' : statusOn(d, today) });
      n++;
    }
    return { occurrences, missed };
  }

  // An ended routine never extends: it stopped.
  const extend = r.missedPolicy === 'carry-extend' && r.endDate != null && r.endedAt == null;
  const stopAt = extend ? addDays(today > last ? today : last, EXTEND_LIMIT_DAYS) : last;
  let next = 0;
  for (let d = from; next < planned.length && d <= stopAt; d = addDays(d, 1)) {
    // Workouts done by this day take the day they were done on.
    let usedToday = false;
    for (let on = counted.get(next); on != null && on <= d; on = counted.get(next)) {
      occurrences.push({ occurrence: next, templateId: planned[next]!, date: on, status: 'done' });
      usedToday ||= on === d;
      next++;
    }
    if (next >= planned.length || (!extend && d > last)) break;
    // Under extend, days past the end train on the routine's weekdays (the plan's own rotation index).
    if (usedToday || !templateOn(r, d, next)) continue;
    if (d < today) {
      missed.push({ date: d, occurrence: next, templateId: planned[next]! });
      continue;
    }
    occurrences.push({ occurrence: next, templateId: planned[next]!, date: d, status: statusOn(d, today) });
    next++;
  }
  for (; next < planned.length; next++) {
    const on = counted.get(next);
    if (on != null) occurrences.push({ occurrence: next, templateId: planned[next]!, date: on, status: 'done' });
    else if (!open) occurrences.push({ occurrence: next, templateId: planned[next]!, date: null, status: 'dropped' });
  }
  return { occurrences, missed };
}

/** The bits of a workout that say which routine workout it did. */
export interface ScheduledWorkout {
  startedAt: string;
  endedAt: string | null;
  scheduled?: ScheduledRef | null;
}

/**
 * The occurrences of a routine that finished workouts did, with the day each was first done in
 * the routine's zone (the day the workout started). Workouts done before an edit counted under
 * the old plan's numbering (they are in `history`), so they are left out.
 */
export function doneOccurrences(r: Pick<Routine, 'id' | 'timeZone' | 'planFrom'>, workouts: readonly ScheduledWorkout[]): Map<number, DateKey> {
  const out = new Map<number, DateKey>();
  for (const w of workouts) {
    if (w.endedAt == null || w.scheduled?.routineId !== r.id) continue;
    const day = dateKeyAt(Date.parse(w.startedAt), r.timeZone);
    if (r.planFrom != null && day < r.planFrom) continue;
    const had = out.get(w.scheduled.occurrence);
    if (had == null || day < had) out.set(w.scheduled.occurrence, day);
  }
  return out;
}

/** What decides where workouts land. A new name, note or reminder moves nothing. */
export function routinePlanKey(r: Routine): string {
  const s = r.schedule;
  const schedule = s.kind === 'weekly' ? WEEKDAYS.map((d) => s.days[d] ?? '') : [WEEKDAYS.filter((d) => s.days.includes(d)), s.sequence];
  return JSON.stringify([r.startDate, r.endDate, r.timeZone, r.missedPolicy, s.kind, schedule]);
}

/**
 * The routine to save when `prev` is edited into `next` on `today` (in prev's zone). An edit that
 * moves no workout keeps the plan as it is. An edit that does, after the routine started, keeps
 * what already happened: workouts done, missed and skipped so far go into `history`, and the new
 * plan counts from today (from tomorrow when one was already done today, so it isn't done twice).
 * A new routine (prev null) and one not started yet start clean.
 */
export function replanRoutine(prev: Routine | null, next: Routine, done: DoneOccurrences, today: DateKey): Routine {
  const fresh: Routine = { ...next, planFrom: null, history: [] };
  if (prev == null) return fresh;
  const kept: Routine = { ...next, planFrom: prev.planFrom, history: prev.history };
  if (today < prev.startDate) return fresh;
  // Re-edited the same day an edit moved the plan to tomorrow: nothing has happened under it yet.
  if (routinePlanKey(prev) === routinePlanKey(next) || today < planStart(prev)) return kept;

  const resolved = resolveRoutine(prev, done, today);
  const from = planStart(prev);
  const templateOf = new Map(resolved.occurrences.map((o) => [o.occurrence, o.templateId]));
  const past: RoutineHistoryEntry[] = [];
  // Done workouts go in on the day they were done, wherever they were planned (one done early
  // for a later day counts too, or the new plan would credit its number to another workout).
  let lastDone: DateKey | null = null;
  for (const [occurrence, day] of done) {
    const templateId = templateOf.get(occurrence);
    if (day < from || templateId == null) continue;
    past.push({ date: day, templateId, status: 'done' });
    if (lastDone == null || day > lastDone) lastDone = day;
  }
  for (const o of resolved.occurrences) {
    if (o.status === 'missed' && o.date != null) past.push({ date: o.date, templateId: o.templateId, status: 'skipped' });
  }
  for (const m of resolved.missed) past.push({ date: m.date, templateId: m.templateId, status: 'missed' });
  const history = [...prev.history, ...past].sort((a, b) => a.date.localeCompare(b.date) || a.templateId.localeCompare(b.templateId));
  // Counts from today, or from the day after the last workout done under the old plan (so a
  // workout done today isn't counted again under the new numbering).
  const planFrom = lastDone != null && lastDone >= today ? addDays(lastDone, 1) : today;
  return { ...next, planFrom, history: history.slice(-3000) };
}

// ── what a screen shows ───────────────────────────────────────────────────────

export type RoutineDayStatus = 'done' | 'missed' | 'skipped' | 'due' | 'upcoming';

export interface RoutineDay {
  date: DateKey;
  templateId: string;
  status: RoutineDayStatus;
  /** Set for a workout still to do: the planned workout to start for it. */
  occurrence: number | null;
}

export interface RoutineOverview {
  /** Every day with a workout on it (history included), oldest first; same-day entries in plan order. */
  days: RoutineDay[];
  /** Today's if it is due, else the next one coming. */
  next: RoutineDay | null;
  counts: { done: number; missed: number; skipped: number; ahead: number; dropped: number };
  /** not-started: before its first day; finished: past its last day, or ended by hand. */
  state: 'not-started' | 'running' | 'finished';
}

export function routineOverview(r: Routine, resolved: ResolvedRoutine, today: DateKey): RoutineOverview {
  const stopped = endedOn(r);
  const ended = stopped != null;
  // Ended on a training day before its workout was done: that one is not planned any more, so it was not missed either.
  const off = (date: DateKey) => date === stopped;
  const days: RoutineDay[] = [
    ...r.history.map((h) => ({ date: h.date, templateId: h.templateId, status: h.status, occurrence: null })),
    ...resolved.occurrences.flatMap((o): RoutineDay[] =>
      o.date == null || o.status === 'dropped' || (ended && (o.status === 'due' || o.status === 'upcoming')) || (o.status === 'missed' && off(o.date))
        ? []
        : [{ date: o.date, templateId: o.templateId, status: o.status === 'missed' ? 'skipped' : o.status, occurrence: o.status === 'due' || o.status === 'upcoming' ? o.occurrence : null }],
    ),
    ...resolved.missed.filter((m) => !off(m.date)).map((m) => ({ date: m.date, templateId: m.templateId, status: 'missed' as const, occurrence: null })),
  ];
  // Stable: within a day, history, then the plan's order, then misses.
  days.sort((a, b) => a.date.localeCompare(b.date));
  const ahead = days.filter((d) => d.status === 'due' || d.status === 'upcoming');
  const count = (s: RoutineDayStatus) => days.filter((d) => d.status === s).length;
  const last = lastDay(r, today);
  const finished = r.endedAt != null || (ahead.length === 0 && today > last);
  return {
    days,
    next: ahead[0] ?? null,
    counts: { done: count('done'), missed: count('missed'), skipped: count('skipped'), ahead: ahead.length, dropped: resolved.occurrences.filter((o) => o.status === 'dropped').length },
    state: today < r.startDate ? 'not-started' : finished ? 'finished' : 'running',
  };
}

/** How far a routine is, as its page says it: the whole of it when it has an end, else one week of it. */
export interface RoutineProgress {
  span: 'whole' | 'week';
  done: number;
  of: number;
  /** The workouts of that week in order; empty for a whole routine. */
  marks: RoutineDayStatus[];
  /** The Monday of that week: this one, or the next that has a workout when this one has none. Null for a whole routine. */
  week: DateKey | null;
  /** Workouts done since it began. */
  total: number;
  missed: number;
  /** Its last day: the day it was ended, or its end date, pushed back where missed workouts extend it. */
  ends: DateKey | null;
}

export const mondayOf = (day: DateKey): DateKey => addDays(day, -WEEKDAYS.indexOf(weekdayOf(day)));

export function routineProgress(r: Routine, { counts, days, next }: RoutineOverview, today: DateKey): RoutineProgress {
  const same = { total: counts.done, missed: counts.missed + counts.skipped };
  const end = endedOn(r) ?? r.endDate;
  if (end) {
    const last = days.at(-1)?.date;
    // A missed day under carry is a day, not a workout: that workout stands on a later one.
    return { ...same, span: 'whole', done: counts.done, of: counts.done + counts.skipped + counts.ahead + counts.dropped, marks: [], week: null, ends: !r.endedAt && last && last > end ? last : end };
  }
  const on = (monday: DateKey) => days.filter((d) => d.status !== 'missed' && mondayOf(d.date) === monday).map((d) => d.status);
  const now = mondayOf(today);
  const week = on(now).length || !next ? now : mondayOf(next.date);
  const marks = on(week);
  return { ...same, span: 'week', done: marks.filter((m) => m === 'done').length, of: marks.length, marks, week, ends: null };
}

export interface DueWorkout {
  routine: Routine;
  occurrence: number;
  templateId: string;
  date: DateKey;
  status: 'due' | 'upcoming';
}

/**
 * Across all routines (they may overlap): what's due today in each routine's own zone, and
 * otherwise each routine's next workout. Today's come first, then by date.
 */
export function nextWorkouts(routines: readonly Routine[], done: ReadonlyMap<string, DoneOccurrences>, now: number): DueWorkout[] {
  const out: DueWorkout[] = [];
  for (const r of routines) {
    if (r.endedAt) continue;
    const today = dateKeyAt(now, r.timeZone);
    const res = resolveRoutine(r, done.get(r.id) ?? new Map(), today);
    const due = res.occurrences.filter((o) => o.status === 'due');
    const pick = due.length ? due : res.occurrences.filter((o) => o.status === 'upcoming').slice(0, 1);
    for (const o of pick) out.push({ routine: r, occurrence: o.occurrence, templateId: o.templateId, date: o.date!, status: o.status as 'due' | 'upcoming' });
  }
  return out.sort((a, b) => (a.status === b.status ? a.date.localeCompare(b.date) : a.status === 'due' ? -1 : 1));
}

// ── reminders ─────────────────────────────────────────────────────────────────

/** How far ahead reminders are scheduled; opening the app (or any change) moves the window. */
export const REMINDER_HORIZON_DAYS = 14;
/** iOS keeps at most 64 scheduled local notifications per app; leave room for others. */
export const REMINDER_LIMIT = 40;
export const ROUTINE_REMINDER_PREFIX = 'routine:';

export interface RoutineReminder {
  /** Stable for a planned workout, so a resync replaces rather than doubles it. */
  id: string;
  fireAt: number;
  routineId: string;
  occurrence: number;
  title: string;
  body: string;
}

export const routineReminderId = (routineId: string, occurrence: number) => `${ROUTINE_REMINDER_PREFIX}${routineId}:${occurrence}`;

/**
 * Reminders for workouts due or coming in the next REMINDER_HORIZON_DAYS days, at each routine's
 * reminder time in its zone. Leaves out routines without a reminder, workouts done or in progress
 * (`inProgress`), times already past, and templates that no longer exist.
 *
 * Under carry, a day missed while the app stays closed moves every later workout, and scheduled
 * reminders can't follow. So only a carry routine's first reminder names its workout (nothing can
 * be missed before it); later ones say it is a workout day, and the routine page shows which.
 */
export function planRoutineReminders(o: {
  routines: readonly Routine[];
  done: ReadonlyMap<string, DoneOccurrences>;
  templateNames: ReadonlyMap<string, string>;
  now: number;
  inProgress?: ScheduledRef | null;
}): RoutineReminder[] {
  const out: RoutineReminder[] = [];
  for (const r of o.routines) {
    if (!r.reminder || r.endedAt) continue;
    const today = dateKeyAt(o.now, r.timeZone);
    const horizon = addDays(today, REMINDER_HORIZON_DAYS);
    const minute = minuteOfDay(r.reminder.time);
    const carries = r.missedPolicy !== 'skip';
    let named = false;
    for (const occ of resolveRoutine(r, o.done.get(r.id) ?? new Map(), today).occurrences) {
      if ((occ.status !== 'due' && occ.status !== 'upcoming') || occ.date == null || occ.date > horizon) continue;
      if (o.inProgress?.routineId === r.id && o.inProgress.occurrence === occ.occurrence) continue;
      const name = o.templateNames.get(occ.templateId);
      if (name == null) continue;
      const fireAt = epochAt(occ.date, minute, r.timeZone);
      if (fireAt <= o.now) continue;
      const title = carries && named ? 'Workout day' : `${name} today`;
      named = true;
      out.push({ id: routineReminderId(r.id, occ.occurrence), fireAt, routineId: r.id, occurrence: occ.occurrence, title, body: r.name });
    }
  }
  return out.sort((a, b) => a.fireAt - b.fireAt || a.id.localeCompare(b.id)).slice(0, REMINDER_LIMIT);
}
