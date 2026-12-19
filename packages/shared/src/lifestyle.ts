/**
 * Lifestyle vocabularies shared by diet, body and sleep (lifestyle 1.4, X-11). Lookup tables in
 * Postgres (`npm run db:lookups`). Ids are stored in rows: never rename one.
 */

/** Kinds of imported data a user picks one preferred source for ("one truth per day", principle 8). */
export const DATA_KINDS = ['sleep', 'weight', 'body_fat', 'body_composition', 'circumference', 'steps', 'cycle'] as const;

/** Opt-in lifestyle reminders (X-11). Routine reminders stay on routines. */
export const REMINDER_KINDS = ['weigh_in', 'meal_logging', 'sleep_checkin', 'daily_stack'] as const;
