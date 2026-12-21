/**
 * The lifestyle reminders a phone schedules (X-11): weigh-in, meal logging, morning check-in and the
 * daily stack, each off until the user turns it on, at the time they set, on every day of the next
 * REMINDERS.horizonDays. A day's reminder is left out once what it asks for is done that day (a
 * weigh-in from any source, the day marked complete, the check-in, every stack that doesn't log
 * itself logged), so a reminder never asks for something already there. Pure: the phone gives it
 * the settings, the stacks and what is done, and keeps the notifications exactly in step (the same
 * way as routine reminders, ADR 0025).
 */
import { addDays, dateKeyAt, epochAt, minuteOfDay, type DateKey } from './calendar.ts';
import { REMINDER_KINDS } from './lifestyle.ts';
import { REMINDERS } from './lifestyle-constants.ts';

export type ReminderKind = (typeof REMINDER_KINDS)[number];
export const LIFESTYLE_REMINDER_PREFIX = 'lifestyle:';
export const lifestyleReminderId = (kind: ReminderKind, day: DateKey) => `${LIFESTYLE_REMINDER_PREFIX}${kind}:${day}`;

/** A scheduled reminder's kind and day from its id, or null for any other notification. */
export function parseLifestyleReminderId(id: string): { kind: ReminderKind; day: DateKey } | null {
  if (!id.startsWith(LIFESTYLE_REMINDER_PREFIX)) return null;
  const [kind, day] = id.slice(LIFESTYLE_REMINDER_PREFIX.length).split(':');
  return (REMINDER_KINDS as readonly string[]).includes(kind ?? '') && /^\d{4}-\d{2}-\d{2}$/.test(day ?? '') ? { kind: kind as ReminderKind, day: day! } : null;
}

export interface LifestyleReminder {
  id: string;
  kind: ReminderKind;
  day: DateKey;
  fireAt: number;
  title: string;
  body: string;
}

/** What is already done, by lifestyle day. */
export interface RemindersDone {
  weighInDays: ReadonlySet<DateKey>;
  checkinDays: ReadonlySet<DateKey>;
  completeDays: ReadonlySet<DateKey>;
  /** Stacks logged on each day (food entries carrying the stack's id). */
  stacksLogged: ReadonlyMap<DateKey, ReadonlySet<string>>;
}

/** A stack that a reminder can ask for: one that doesn't log itself (D-11). */
export interface ReminderStack {
  id: string;
  name: string;
  autoLog: boolean;
}

const TEXT: Record<Exclude<ReminderKind, 'daily_stack'>, { title: string; body: string }> = {
  weigh_in: { title: 'Weigh in', body: 'Step on the scale before breakfast.' },
  meal_logging: { title: 'Log today’s food', body: 'Anything left to add? Mark the day complete when it’s all in.' },
  sleep_checkin: { title: 'Morning check-in', body: 'How rested do you feel?' },
};

/** Is the kind's thing done on a day (so its reminder that day is left out, or taken down if shown)? */
export function reminderDone(kind: ReminderKind, day: DateKey, done: RemindersDone, stacks: readonly ReminderStack[]): boolean {
  switch (kind) {
    case 'weigh_in':
      return done.weighInDays.has(day);
    case 'sleep_checkin':
      return done.checkinDays.has(day);
    case 'meal_logging':
      return done.completeDays.has(day);
    case 'daily_stack': {
      const logged = done.stacksLogged.get(day);
      return stacks.filter((s) => !s.autoLog).every((s) => logged?.has(s.id));
    }
  }
}

/**
 * The reminders to have scheduled now: each turned-on kind with a time, on each day from today in
 * `tz` for REMINDERS.horizonDays, not yet past and not already done; the daily stack only when a stack
 * that doesn't log itself is left that day, naming them. Soonest first, at most REMINDERS.limit.
 */
export function planLifestyleReminders(o: {
  reminders: readonly { kind: string; enabled: boolean; localTime: string | null }[];
  stacks: readonly ReminderStack[];
  done: RemindersDone;
  now: number;
  tz: string;
}): LifestyleReminder[] {
  const today = dateKeyAt(o.now, o.tz);
  const out: LifestyleReminder[] = [];
  for (const r of o.reminders) {
    if (!r.enabled || !r.localTime || !(REMINDER_KINDS as readonly string[]).includes(r.kind)) continue;
    const kind = r.kind as ReminderKind;
    const minute = minuteOfDay(r.localTime);
    for (let i = 0; i < REMINDERS.horizonDays; i++) {
      const day = addDays(today, i);
      const fireAt = epochAt(day, minute, o.tz);
      if (fireAt <= o.now || reminderDone(kind, day, o.done, o.stacks)) continue;
      if (kind === 'daily_stack') {
        const logged = o.done.stacksLogged.get(day);
        const left = o.stacks.filter((s) => !s.autoLog && !logged?.has(s.id)).map((s) => s.name);
        out.push({ id: lifestyleReminderId(kind, day), kind, day, fireAt, title: left.length === 1 ? `Take ${left[0]}` : 'Take your stacks', body: left.join(', ') });
      } else out.push({ id: lifestyleReminderId(kind, day), kind, day, fireAt, ...TEXT[kind] });
    }
  }
  return out.sort((a, b) => a.fireAt - b.fireAt || a.id.localeCompare(b.id)).slice(0, REMINDERS.limit);
}
