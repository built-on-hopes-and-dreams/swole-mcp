/**
 * What the lifestyle reminders are planned from (X-11), read from this phone's store: the settings,
 * the meal slots' reminder times, the stacks and what is already done each day. No native code, so node tests run it on a real engine.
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
  type ReminderSlot,
  type ReminderStack,
  type ReminderTarget,
  type RemindersDone,
} from '@swole/shared';
import type { Engine } from '../../data/engine';
import { healthDataAllowed } from '../lifestyle/consent';

/** The tables whose change can move a lifestyle reminder. */
export const LIFESTYLE_REMINDER_TABLES = ['lifestyle_settings', 'reminder_settings', 'meal_slots', 'daily_stacks', 'food_entries', 'body_measurements', 'sleep_checkins', 'day_statuses'] as const;

const daysOf = (engine: Engine, sql: string, from: DateKey, to: DateKey) =>
  new Set(engine.sql.getAllSync<{ d: string }>(sql, engine.owner, from, to).map((r) => r.d));

/** Rows of (day, id) as a map of day to ids. */
const byDay = (rows: readonly { d: string; id: string }[]) => {
  const out = new Map<DateKey, Set<string>>();
  for (const r of rows) (out.get(r.d) ?? out.set(r.d, new Set()).get(r.d)!).add(r.id);
  return out;
};

/** What the planner needs from this phone's store, for the days from `from` to `to`. */
export function reminderInputs(
  engine: Engine,
  from: DateKey,
  to: DateKey,
): { reminders: { kind: string; enabled: boolean; localTime: string | null }[]; slots: ReminderSlot[]; stacks: ReminderStack[]; done: RemindersDone } {
  const settings = engine.aggregate('lifestyle_settings', {})?.value;
  const stacks = engine.aggregates('daily_stack', { archived_at: null }).map(({ value: s }) => ({ id: s.id, name: s.name, autoLog: s.autoLog }));
  const slots = engine.aggregates('meal_slot', { archived_at: null }, [['position', 'asc']]).map(({ value: s }) => ({ id: s.id, name: s.name, reminderTime: s.reminderTime }));
  const day = 'substr(day, 1, 10)';
  const entries = (col: string) =>
    byDay(engine.sql.getAllSync<{ d: string; id: string }>(`SELECT DISTINCT ${day} AS d, ${col} AS id FROM main.food_entries WHERE owner_id = ? AND ${col} IS NOT NULL AND ${day} BETWEEN ? AND ?`, engine.owner, from, to));
  return {
    reminders: settings?.reminders ?? [],
    slots,
    stacks,
    done: {
      weighInDays: daysOf(engine, `SELECT DISTINCT ${day} AS d FROM main.body_measurements WHERE kind_id = 'weight' AND owner_id = ? AND ${day} BETWEEN ? AND ?`, from, to),
      checkinDays: daysOf(engine, `SELECT DISTINCT ${day} AS d FROM main.sleep_checkins WHERE owner_id = ? AND ${day} BETWEEN ? AND ?`, from, to),
      completeDays: daysOf(engine, `SELECT DISTINCT ${day} AS d FROM main.day_statuses WHERE owner_id = ? AND complete = 1 AND ${day} BETWEEN ? AND ?`, from, to),
      mealsLogged: entries('meal_slot_id'),
      stacksLogged: entries('stack_id'),
    },
  };
}

/** The reminders this phone should hold now, and what tells a shown one it is stale (its target turned off, or done). */
export function lifestylePlan(engine: Engine, tz: string): { planned: LifestyleReminder[]; on: (target: ReminderTarget) => boolean; done: (target: ReminderTarget, day: string) => boolean } {
  const now = engine.now().getTime();
  const today = dateKeyAt(now, tz);
  // A day before today too: a reminder shown last night is judged by its own day.
  const read = reminderInputs(engine, addDays(today, -1), addDays(today, REMINDERS.horizonDays));
  // Without the health-data consent nothing but a weigh-in can be recorded, so only its reminder stays.
  const inputs = healthDataAllowed(engine) ? read : { ...read, reminders: read.reminders.filter((r) => r.kind === 'weigh_in'), slots: [] };
  const planned = planLifestyleReminders({ ...inputs, now, tz });
  const kinds = new Set(inputs.reminders.filter((r) => r.enabled && r.localTime && (REMINDER_KINDS as readonly string[]).includes(r.kind)).map((r) => r.kind));
  const slots = new Set(inputs.slots.filter((s) => s.reminderTime).map((s) => s.id));
  return {
    planned,
    on: (t) => (t.kind === 'meal' ? slots.has(t.slotId) : kinds.has(t.kind)),
    done: (t, day) => reminderDone(t, day, inputs.done, inputs.stacks),
  };
}
