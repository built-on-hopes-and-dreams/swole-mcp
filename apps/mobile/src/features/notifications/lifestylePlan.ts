/**
 * What the lifestyle reminders are planned from (X-11), read from this phone's store: the settings,
 * the stacks and what is already done each day. No native code, so node tests run it on a real engine.
 */
import {
  REMINDERS,
  REMINDER_KINDS,
  addDays,
  dateKeyAt,
  planLifestyleReminders,
  reminderDone,
  type DateKey,
  type LifestyleReminder,
  type ReminderKind,
  type ReminderStack,
  type RemindersDone,
} from '@swole/shared';
import type { Engine } from '../../data/engine';
import { healthDataAllowed } from '../lifestyle/consent';

/** The tables whose change can move a lifestyle reminder. */
export const LIFESTYLE_REMINDER_TABLES = ['lifestyle_settings', 'reminder_settings', 'daily_stacks', 'food_entries', 'weigh_ins', 'sleep_checkins', 'day_statuses'] as const;

const daysOf = (engine: Engine, sql: string, from: DateKey, to: DateKey) =>
  new Set(engine.sql.getAllSync<{ d: string }>(sql, engine.owner, from, to).map((r) => r.d));

/** What the planner needs from this phone's store, for the days from `from` to `to`. */
export function reminderInputs(engine: Engine, from: DateKey, to: DateKey): { reminders: { kind: string; enabled: boolean; localTime: string | null }[]; stacks: ReminderStack[]; done: RemindersDone } {
  const settings = engine.aggregate('lifestyle_settings', {})?.value;
  const stacks = engine.aggregates('daily_stack', { archived_at: null }).map(({ value: s }) => ({ id: s.id, name: s.name, autoLog: s.autoLog }));
  const day = 'substr(day, 1, 10)';
  const stacksLogged = new Map<DateKey, Set<string>>();
  for (const r of engine.sql.getAllSync<{ d: string; stack_id: string }>(`SELECT DISTINCT ${day} AS d, stack_id FROM main.food_entries WHERE owner_id = ? AND stack_id IS NOT NULL AND ${day} BETWEEN ? AND ?`, engine.owner, from, to))
    (stacksLogged.get(r.d) ?? stacksLogged.set(r.d, new Set()).get(r.d)!).add(r.stack_id);
  return {
    reminders: settings?.reminders ?? [],
    stacks,
    done: {
      weighInDays: daysOf(engine, `SELECT DISTINCT ${day} AS d FROM main.weigh_ins WHERE owner_id = ? AND ${day} BETWEEN ? AND ?`, from, to),
      checkinDays: daysOf(engine, `SELECT DISTINCT ${day} AS d FROM main.sleep_checkins WHERE owner_id = ? AND ${day} BETWEEN ? AND ?`, from, to),
      completeDays: daysOf(engine, `SELECT DISTINCT ${day} AS d FROM main.day_statuses WHERE owner_id = ? AND complete = 1 AND ${day} BETWEEN ? AND ?`, from, to),
      stacksLogged,
    },
  };
}

/** The reminders this phone should hold now, and what tells a shown one it is stale. */
export function lifestylePlan(engine: Engine, tz: string): { planned: LifestyleReminder[]; on: Set<ReminderKind>; done: (kind: ReminderKind, day: string) => boolean } {
  const now = engine.now().getTime();
  const today = dateKeyAt(now, tz);
  // A day before today too: a reminder shown last night is judged by its own day.
  const read = reminderInputs(engine, addDays(today, -1), addDays(today, REMINDERS.horizonDays));
  // Without the health-data consent nothing but a weigh-in can be recorded, so only its reminder stays.
  const inputs = healthDataAllowed(engine) ? read : { ...read, reminders: read.reminders.filter((r) => r.kind === 'weigh_in') };
  const planned = planLifestyleReminders({ ...inputs, now, tz });
  const on = new Set(inputs.reminders.filter((r) => r.enabled && r.localTime && (REMINDER_KINDS as readonly string[]).includes(r.kind)).map((r) => r.kind as ReminderKind));
  return { planned, on, done: (kind, day) => reminderDone(kind, day, inputs.done, inputs.stacks) };
}
