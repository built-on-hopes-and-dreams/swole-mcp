import { WEEKDAYS, addDays, dateKeyAt, routineProblem, routineSchema, type MissedPolicy, type Routine, type Weekday } from '@swole/shared';

/**
 * The routine editor's state, and turning it into a routine (ADR 0025). Kept apart from the
 * screen so the rules are tested in Node.
 */
export interface RoutineForm {
  name: string;
  note: string;
  kind: 'weekly' | 'rotation';
  /** Weekly: a template for each training day. */
  weekly: Partial<Record<Weekday, string>>;
  /** Rotation: the days you train, and the templates taken in turn. */
  rotationDays: Weekday[];
  sequence: string[];
  startDate: string | null;
  endDate: string | null;
  ends: 'open' | 'date';
  missedPolicy: MissedPolicy;
  reminder: string | null;
}

export const WEEKDAY_LABEL: Record<Weekday, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
export const WEEKDAY_SHORT: Record<Weekday, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };

/** Reminder times every 15 minutes, 5:00 to 23:45. */
export const REMINDER_TIMES: readonly string[] = Array.from({ length: (24 - 5) * 4 }, (_, i) => {
  const m = 5 * 60 + i * 15;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
});

export const reminderLabel = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

export function formFromRoutine(r: Routine | null, today: string): RoutineForm {
  if (!r)
    return { name: '', note: '', kind: 'weekly', weekly: {}, rotationDays: [], sequence: [], startDate: today, endDate: addDays(today, 8 * 7 - 1), ends: 'date', missedPolicy: 'skip', reminder: null };
  const s = r.schedule;
  return {
    name: r.name,
    note: r.note,
    kind: s.kind,
    weekly: s.kind === 'weekly' ? { ...s.days } : {},
    rotationDays: s.kind === 'rotation' ? [...s.days] : [],
    sequence: s.kind === 'rotation' ? [...s.sequence] : [],
    startDate: r.startDate,
    endDate: r.endDate,
    ends: r.endDate ? 'date' : 'open',
    missedPolicy: r.missedPolicy,
    reminder: r.reminder?.time ?? null,
  };
}

/** These days given a template, or rest (null). `only`: the template they were opened as; given that one again, it is done on these days and no other. */
export function giveDays(week: RoutineForm['weekly'], days: readonly Weekday[], id: string | null, only: string | null = null): RoutineForm['weekly'] {
  return Object.fromEntries(
    WEEKDAYS.flatMap((d) => {
      const has = days.includes(d) ? id : only !== null && only === id && week[d] === only ? null : (week[d] ?? null);
      return has === null ? [] : [[d, has]];
    }),
  );
}

/** Each template of a week once, in the order its days come, with those days. */
export function placed(week: RoutineForm['weekly']): { id: string; days: Weekday[] }[] {
  const by = new Map<string, Weekday[]>();
  for (const d of WEEKDAYS) if (week[d]) by.set(week[d], [...(by.get(week[d]) ?? []), d]);
  return [...by].map(([id, days]) => ({ id, days }));
}

/** "Monday", "Mon, Thu", "Every day". */
export const daysLabel = (days: readonly Weekday[]) => (days.length === 7 ? 'Every day' : days.length === 1 ? WEEKDAY_LABEL[days[0]!] : WEEKDAYS.filter((d) => days.includes(d)).map((d) => WEEKDAY_SHORT[d]).join(', '));

export type FormProblem = 'no-name' | 'no-days' | 'no-templates' | 'ends-before-start' | 'no-start' | 'no-end' | 'open-carry-extend';

export const PROBLEM_TEXT: Record<FormProblem, string> = {
  'no-name': 'Give it a name',
  'no-days': 'Pick at least one training day',
  'no-templates': 'Add at least one template',
  'ends-before-start': 'It ends before it starts',
  'no-start': 'Enter a start date',
  'no-end': 'Enter an end date, or keep it going',
  'open-carry-extend': 'Pushing the end date back needs an end date',
};

/**
 * The routine to save, or what's missing. `base` is the routine being edited (its id, zone and
 * plan are kept; `routines.save` replans it), or the new one's id and zone.
 */
export function routineFromForm(
  f: RoutineForm,
  base: Pick<Routine, 'id' | 'timeZone' | 'createdAt'> & Partial<Routine>,
  now: number,
): { ok: true; routine: Routine } | { ok: false; problem: FormProblem } {
  if (!f.startDate) return { ok: false, problem: 'no-start' };
  if (f.ends === 'date' && !f.endDate) return { ok: false, problem: 'no-end' };
  if (f.ends === 'open' && f.missedPolicy === 'carry-extend') return { ok: false, problem: 'open-carry-extend' };
  const schedule =
    f.kind === 'weekly'
      ? { kind: 'weekly' as const, days: Object.fromEntries(WEEKDAYS.filter((d) => f.weekly[d]).map((d) => [d, f.weekly[d]!])) }
      : { kind: 'rotation' as const, days: WEEKDAYS.filter((d) => f.rotationDays.includes(d)), sequence: f.sequence };
  const draft = { name: f.name.trim(), schedule, startDate: f.startDate, endDate: f.ends === 'date' ? f.endDate : null };
  const problem = routineProblem(draft);
  if (problem) return { ok: false, problem };
  const at = new Date(now).toISOString();
  const routine = routineSchema.parse({
    planFrom: null,
    history: [],
    endedAt: null,
    ...base,
    ...draft,
    note: f.note.trim(),
    missedPolicy: f.missedPolicy,
    reminder: f.reminder ? { time: f.reminder } : null,
    updatedAt: at,
  });
  return { ok: true, routine };
}

/** The phone's zone (Hermes has Intl time zones; a missing one is an error, not UTC). */
export function deviceTimeZone(): string {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (!tz) throw new Error('This phone reports no time zone');
  return tz;
}

export const todayHere = (now = Date.now()) => dateKeyAt(now, deviceTimeZone());
