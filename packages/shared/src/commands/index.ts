/**
 * Every command an agent can call (ADR 0026). The API turns this list into MCP tools and REST
 * routes; nothing else may change a user's training on an agent's behalf.
 */
import { ACCOUNT_COMMANDS } from './account.ts';
import type { z } from 'zod';
import type { CommandDef } from './define.ts';
import { EXERCISE_COMMANDS } from './exercises.ts';
import { ROUTINE_COMMANDS } from './routines.ts';
import { TEMPLATE_COMMANDS } from './templates.ts';
import { WORKOUT_COMMANDS } from './workouts.ts';

export * from './define.ts';
export { CHANGE_ACTIONS, changeSummary, changeSummarySchema, changesCursor, type ChangeSummary } from './account.ts';

export const COMMANDS: readonly CommandDef[] = [
  ...EXERCISE_COMMANDS,
  ...WORKOUT_COMMANDS,
  ...TEMPLATE_COMMANDS,
  ...ROUTINE_COMMANDS,
  ...ACCOUNT_COMMANDS,
] as unknown as readonly CommandDef[];

export const commandByName = (name: string): CommandDef | undefined => COMMANDS.find((c) => c.name === name);

// ── typed client ──────────────────────────────────────────────────────────────

type AnyCommand =
  | (typeof EXERCISE_COMMANDS)[number]
  | (typeof WORKOUT_COMMANDS)[number]
  | (typeof TEMPLATE_COMMANDS)[number]
  | (typeof ROUTINE_COMMANDS)[number]
  | (typeof ACCOUNT_COMMANDS)[number];
export type CommandName = AnyCommand['name'];
type CommandOf<N extends CommandName> = Extract<AnyCommand, { name: N }>;
/** What `POST /v1/commands/<name>` takes. */
export type CommandInput<N extends CommandName> = z.input<CommandOf<N>['input']>;
/** What it answers with (2xx). Errors use `commandErrorSchema`. */
export type CommandOutput<N extends CommandName> = z.output<CommandOf<N>['output']>;

export const commandPath = (name: CommandName) => `/v1/commands/${name}`;
export const commandOutputSchema = <N extends CommandName>(name: N) => commandByName(name)!.output as CommandOf<N>['output'];
