/**
 * Every command (ADR 0048): the one write path of the app and of agents. The API turns this list
 * into REST routes, sync push handlers and (for commands agents may call) MCP tools; the phone runs
 * the same handlers on its mirror.
 */
import type { z } from 'zod';
import { ACCOUNT_COMMANDS } from './account.ts';
import { BODY_COMMANDS } from './body.ts';
import { DIET_COMMANDS } from './diet.ts';
import { SLEEP_COMMANDS } from './sleep.ts';
import { MEASUREMENT_COMMANDS } from './measurements.ts';
import { HEALTH_COMMANDS, HEALTH_DATA_WRITES, requireHealthDataConsent } from './health.ts';
import { FUEL_COMMANDS } from './fuel.ts';
import type { CommandDef } from './define.ts';
import { EXERCISE_COMMANDS } from './exercises.ts';
import { PROFILE_COMMANDS } from './profile.ts';
import { ROUTINE_COMMANDS } from './routines.ts';
import { SHARE_COMMANDS } from './shares.ts';
import { WORKOUT_MEDIA_COMMANDS } from './workout-media.ts';
import { TEMPLATE_COMMANDS } from './templates.ts';
import { TIMER_COMMANDS } from './timers.ts';
import { WORKOUT_COMMANDS } from './workouts.ts';

export * from './define.ts';
export { HEALTH_DATA_WRITES, requireHealthDataConsent } from './health.ts';
export { CHANGE_ACTIONS, agentChanges, changeSummary, changeSummarySchema, changesCursor, type ChangeSummary, undoChange } from './account.ts';
export { profileView, latestQuery, type WorkoutQuery } from './data.ts';
export { exerciseEdits, routineEdits, templateEdits, type Edit, type TemplateDraftContent } from './edits.ts';
export { adoptedExercise, ownExerciseFields } from './exercises.ts';
export { addedExercise, countedFor, movedAfter, nextSetType, replacedExercise, startedWorkout, turnOfNew, withMedalsOf, withRules } from './workouts.ts';
export { nutrientValuesSchema, stackEntryId } from './diet.ts';
export { DEFAULT_MEAL_SLOTS, defaultMealSlots, entryNutrients, foodOwner, mealSlots, nearestSlot, revisionsFor, shownMealSlots } from './lifestyle-data.ts';
export { exerciseOwner, offeredSetTypes, toLibraryEntry, type LibraryEntry } from './plan.ts';

/** A health-data write runs only with the user's consent (HEALTH_DATA_WRITES), whoever calls it and wherever it runs. */
function withConsent(c: CommandDef): CommandDef {
  if (!HEALTH_DATA_WRITES.has(c.name)) return c;
  return {
    ...c,
    async run(input, tx) {
      await requireHealthDataConsent(tx);
      return c.run(input, tx);
    },
  };
}

export const COMMANDS: readonly CommandDef[] = ([
  ...EXERCISE_COMMANDS,
  ...WORKOUT_COMMANDS,
  ...TEMPLATE_COMMANDS,
  ...ROUTINE_COMMANDS,
  ...TIMER_COMMANDS,
  ...PROFILE_COMMANDS,
  ...MEASUREMENT_COMMANDS,
  ...SHARE_COMMANDS,
  ...WORKOUT_MEDIA_COMMANDS,
  ...DIET_COMMANDS,
  ...BODY_COMMANDS,
  ...SLEEP_COMMANDS,
  ...HEALTH_COMMANDS,
  ...FUEL_COMMANDS,
  ...ACCOUNT_COMMANDS,
] as unknown as readonly CommandDef[]).map(withConsent);

export const commandByName = (name: string): CommandDef | undefined => COMMANDS.find((c) => c.name === name);

/** The commands an agent may call: the MCP tools. */
export const AGENT_COMMANDS = COMMANDS.filter((c) => c.actors.includes('agent'));

// ── typed client ──────────────────────────────────────────────────────────────

type AnyCommand =
  | (typeof EXERCISE_COMMANDS)[number]
  | (typeof WORKOUT_COMMANDS)[number]
  | (typeof TEMPLATE_COMMANDS)[number]
  | (typeof ROUTINE_COMMANDS)[number]
  | (typeof PROFILE_COMMANDS)[number]
  | (typeof SHARE_COMMANDS)[number]
  | (typeof WORKOUT_MEDIA_COMMANDS)[number]
  | (typeof DIET_COMMANDS)[number]
  | (typeof MEASUREMENT_COMMANDS)[number]
  | (typeof BODY_COMMANDS)[number]
  | (typeof SLEEP_COMMANDS)[number]
  | (typeof HEALTH_COMMANDS)[number]
  | (typeof FUEL_COMMANDS)[number]
  | (typeof TIMER_COMMANDS)[number]
  | (typeof ACCOUNT_COMMANDS)[number];
export type CommandName = AnyCommand['name'];
type CommandOf<N extends CommandName> = Extract<AnyCommand, { name: N }>;
/** What `POST /v1/commands/<name>` takes. */
export type CommandInput<N extends CommandName> = z.input<CommandOf<N>['input']>;
/** What it answers with (2xx). Errors use `commandErrorSchema`. */
export type CommandOutput<N extends CommandName> = z.output<CommandOf<N>['output']>;

export const commandPath = (name: CommandName) => `/v1/commands/${name}`;

/** A change to the user's privacy and sharing settings (update_privacy's input): only what is sent changes. */
export type PrivacyPatch = CommandInput<'update_privacy'>;
export const commandOutputSchema = <N extends CommandName>(name: N) => commandByName(name)!.output as CommandOf<N>['output'];
