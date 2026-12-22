/**
 * Lifestyle vocabularies shared by diet, body and sleep (lifestyle 1.4, X-11). Lookup tables in
 * Postgres (`npm run db:lookups`). Ids are stored in rows: never rename one.
 */

/** Kinds of imported data a user picks one preferred source for ("one truth per day", principle 8). */
export const DATA_KINDS = ['sleep', 'weight', 'body_fat', 'body_composition', 'circumference', 'steps', 'cycle'] as const;

/**
 * Opt-in lifestyle reminders with one time each (X-11). Meal logging is one reminder per meal slot, at
 * the slot's own reminder time (`meal_slots.reminder_time`), so it is not a kind here. Routine
 * reminders stay on routines.
 */
export const REMINDER_KINDS = ['weigh_in', 'sleep_checkin', 'daily_stack'] as const;
