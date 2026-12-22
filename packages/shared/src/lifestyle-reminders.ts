/**
 * The lifestyle reminders a phone schedules (X-11): weigh-in, meal logging (one per meal slot, at the
 * slot's own reminder time), morning check-in and the daily stack, each off until the user turns it
 * on, at the time they set, on every day of the next REMINDERS.horizonDays. A day's reminder is left
 * out once what it asks for is done that day (a weigh-in from any source, food in that meal slot or the
 * day marked complete, the check-in, every stack that doesn't log itself logged), so a reminder never
 * asks for something already there. Pure: the phone gives it the settings, the slots, the stacks and
 * what is done, and keeps the notifications exactly in step (the same way as routine reminders, ADR 0025).
 */
import { addDays, dateKeyAt, epochAt, minuteOfDay, type DateKey } from './calendar.ts';
import { REMINDER_KINDS } from './lifestyle.ts';
import { REMINDERS } from './lifestyle-constants.ts';

export type ReminderKind = (typeof REMINDER_KINDS)[number];
/** What a lifestyle reminder is for: a kind with one time, or a meal slot's reminder. */
export type LifestyleReminderKind = ReminderKind | 'meal';
export const LIFESTYLE_REMINDER_KINDS = [...REMINDER_KINDS, 'meal'] as const satisfies readonly LifestyleReminderKind[];
export const LIFESTYLE_REMINDER_PREFIX = 'lifestyle:';

/** What one reminder is about: a kind, or a meal slot by id. */
export type ReminderTarget = { kind: ReminderKind } | { kind: 'meal'; slotId: string };

export const lifestyleReminderId = (target: ReminderTarget, day: DateKey) =>
  target.kind === 'meal' ? `${LIFESTYLE_REMINDER_PREFIX}meal:${target.slotId}:${day}` : `${LIFESTYLE_REMINDER_PREFIX}${target.kind}:${day}`;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A scheduled reminder's target and day from its id, or null for any other notification. */
export function parseLifestyleReminderId(id: string): (ReminderTarget & { day: DateKey }) | null {
  if (!id.startsWith(LIFESTYLE_REMINDER_PREFIX)) return null;
  const parts = id.slice(LIFESTYLE_REMINDER_PREFIX.length).split(':');
  if (parts[0] === 'meal') return parts.length === 3 && UUID.test(parts[1]!) && DAY.test(parts[2]!) ? { kind: 'meal', slotId: parts[1]!, day: parts[2]! } : null;
  const [kind, day] = parts;
  return parts.length === 2 && (REMINDER_KINDS as readonly string[]).includes(kind!) && DAY.test(day!) ? { kind: kind as ReminderKind, day: day! } : null;
}

export interface LifestyleReminder {
  id: string;
  kind: LifestyleReminderKind;
  /** The meal slot of a meal reminder, else null. */
  slotId: string | null;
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
  /** Meal slots with food on each day. */
  mealsLogged: ReadonlyMap<DateKey, ReadonlySet<string>>;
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
  sleep_checkin: { title: 'Morning check-in', body: 'How rested do you feel?' },
};

/** A meal slot as its reminder needs it. */
export interface ReminderSlot {
  id: string;
  name: string;
  /** Local HH:MM; null = no reminder for this slot. */
  reminderTime: string | null;
}

/** Is the target's thing done on a day (so its reminder that day is left out, or taken down if shown)? */
export function reminderDone(target: ReminderTarget, day: DateKey, done: RemindersDone, stacks: readonly ReminderStack[]): boolean {
  switch (target.kind) {
    case 'weigh_in':
      return done.weighInDays.has(day);
    case 'sleep_checkin':
      return done.checkinDays.has(day);
    case 'meal':
      return done.completeDays.has(day) || !!done.mealsLogged.get(day)?.has(target.slotId);
    case 'daily_stack': {
      const logged = done.stacksLogged.get(day);
      return stacks.filter((s) => !s.autoLog).every((s) => logged?.has(s.id));
    }
  }
}

/**
 * The reminders to have scheduled now: each turned-on kind with a time, and each meal slot with a
 * reminder time, on each day from today in `tz` for REMINDERS.horizonDays, not yet past and not already
 * done; the daily stack only when a stack that doesn't log itself is left that day, naming them.
 * Soonest first, at most REMINDERS.limit.
 */
export function planLifestyleReminders(o: {
  reminders: readonly { kind: string; enabled: boolean; localTime: string | null }[];
  slots: readonly ReminderSlot[];
  stacks: readonly ReminderStack[];
  done: RemindersDone;
  now: number;
  tz: string;
}): LifestyleReminder[] {
  const today = dateKeyAt(o.now, o.tz);
  const out: LifestyleReminder[] = [];
  const each = (target: ReminderTarget, localTime: string, make: (day: DateKey) => { title: string; body: string }) => {
    const minute = minuteOfDay(localTime);
    for (let i = 0; i < REMINDERS.horizonDays; i++) {
      const day = addDays(today, i);
      const fireAt = epochAt(day, minute, o.tz);
      if (fireAt <= o.now || reminderDone(target, day, o.done, o.stacks)) continue;
      out.push({ id: lifestyleReminderId(target, day), kind: target.kind, slotId: target.kind === 'meal' ? target.slotId : null, day, fireAt, ...make(day) });
    }
  };
  for (const r of o.reminders) {
    if (!r.enabled || !r.localTime || !(REMINDER_KINDS as readonly string[]).includes(r.kind)) continue;
    const kind = r.kind as ReminderKind;
    if (kind === 'daily_stack')
      each({ kind }, r.localTime, (day) => {
        const logged = o.done.stacksLogged.get(day);
        const left = o.stacks.filter((s) => !s.autoLog && !logged?.has(s.id)).map((s) => s.name);
        return { title: left.length === 1 ? `Take ${left[0]}` : 'Take your stacks', body: left.join(', ') };
      });
    else each({ kind }, r.localTime, () => TEXT[kind]);
  }
  for (const s of o.slots)
    if (s.reminderTime) each({ kind: 'meal', slotId: s.id }, s.reminderTime, () => ({ title: `Log ${s.name}`, body: 'Add what you had. Mark the day complete once it’s all in.' }));
  return out.sort((a, b) => a.fireAt - b.fireAt || a.id.localeCompare(b.id)).slice(0, REMINDERS.limit);
}
