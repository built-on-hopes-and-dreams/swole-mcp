/**
 * The command registry's building blocks (ADR 0048, build spec §7.1).
 *
 * A command is one action, the same for the phone and for agents: a strict input schema, an output
 * schema, who may call it, the permission an agent needs, and a handler. Handlers never touch a
 * database: they read through a `Tx` and stage row writes; the phone runs them optimistically on
 * its mirror (`LocalTx`) and the server runs them authoritatively (`PgTx`). The MCP tools and the
 * REST routes are generated from the list in `index.ts`.
 */
import { z } from 'zod';
import type { BaseTx } from '../db/tx.ts';

// ── permissions ───────────────────────────────────────────────────────────────

/**
 * What an agent may do (lifestyle 2.11). `read` (training) is always granted; `read:health` (diet,
 * body, sleep) and each write area are the user's choice. Every lifestyle write scope requires
 * `read:health` (SCOPE_REQUIRES). Lookup rows in Postgres (`app.agent_scopes`).
 */
export const READ_SCOPES = ['read', 'read:health'] as const;
export const WRITE_SCOPES = ['write:workouts', 'write:templates', 'write:routines', 'write:exercises', 'write:diet', 'write:body', 'write:sleep'] as const;
export const AGENT_SCOPES = [...READ_SCOPES, ...WRITE_SCOPES] as const;
export type AgentScope = (typeof AGENT_SCOPES)[number];
export type WriteScope = (typeof WRITE_SCOPES)[number];
export const agentScopeSchema = z.enum(AGENT_SCOPES);
/** A scope that can only be granted with another. */
export const SCOPE_REQUIRES: Partial<Record<AgentScope, AgentScope>> = {
  'write:diet': 'read:health',
  'write:body': 'read:health',
  'write:sleep': 'read:health',
};

/**
 * The read class of a command's own input, output and notices (its change set's starting class;
 * every row it writes can raise it, `sync.log`): health when every scope it is offered under is a
 * health scope (`read:health` or one that requires it), else training. A command that spans areas
 * (undo) starts at training and takes the class of what it wrote.
 */
export function commandReadClass(def: Pick<CommandDef, 'scopes'>): 'training' | 'health' {
  const health = (s: AgentScope) => s === 'read:health' || SCOPE_REQUIRES[s] === 'read:health';
  return def.scopes.length > 0 && def.scopes.every(health) ? 'health' : 'training';
}

export const SCOPE_LABELS: Record<AgentScope, { label: string; detail: string }> = {
  read: { label: 'Read your training', detail: 'Workouts, templates, routines, exercises and your profile' },
  'write:workouts': { label: 'Log and edit workouts', detail: 'Add past workouts, edit or delete finished ones' },
  'write:templates': { label: 'Manage templates', detail: 'Create, change and delete templates' },
  'write:routines': { label: 'Manage routines', detail: 'Create, change, end and delete routines' },
  'write:exercises': { label: 'Manage exercises', detail: 'Your own exercises, favourites and notes' },
  'read:health': { label: 'Read your diet, body and sleep', detail: 'Food logs, targets, weigh-ins, measurements and sleep (never photos or cycle markers)' },
  'write:diet': { label: 'Log food and targets', detail: 'Food entries, your foods and recipes, water, proposed targets' },
  'write:body': { label: 'Log body data', detail: 'Weigh-ins, measurements and body fat' },
  'write:sleep': { label: 'Log sleep', detail: 'Nights and morning check-ins' },
};

// ── errors and notices ────────────────────────────────────────────────────────

/**
 * Why a command failed. Nothing was written, except where the code is `internal`.
 * - invalid: the input breaks a rule (the path says where).
 * - not_found: a document it names doesn't exist (or was deleted).
 * - stale: the document changed since the version the agent read; read it again.
 * - conflict: the call contradicts what exists (an idempotency key reused, a change already undone).
 * - forbidden: the agent wasn't given the permission this needs.
 * - in_progress: the workout is running on the phone; it can be changed once it's finished.
 * - internal: Swole failed. A write may or may not have been kept: retry with the same
 *   idempotency key (it never writes twice), or read the document to see.
 */
export const COMMAND_ERROR_CODES = ['invalid', 'not_found', 'stale', 'conflict', 'forbidden', 'in_progress', 'internal'] as const;
export type CommandErrorCode = (typeof COMMAND_ERROR_CODES)[number];

export interface CommandErrorDetail {
  /** Where in the input, e.g. ["exercises", 0, "sets", 2, "values", "load"]. */
  path?: (string | number)[];
  entity?: string;
  id?: string;
  /** The current version, for `stale`. */
  version?: string | null;
  [k: string]: unknown;
}

export class CommandError extends Error {
  readonly code: CommandErrorCode;
  readonly detail: CommandErrorDetail;
  constructor(code: CommandErrorCode, message: string, detail: CommandErrorDetail = {}) {
    super(message);
    this.name = 'CommandError';
    this.code = code;
    this.detail = detail;
  }
}

export const commandErrorSchema = z.object({
  error: z.enum(COMMAND_ERROR_CODES),
  message: z.string(),
  detail: z.record(z.string(), z.unknown()).default({}),
});
export type CommandErrorBody = z.infer<typeof commandErrorSchema>;

/** Something the agent should know that isn't an error. Notices never block. */
export const noticeSchema = z.object({
  code: z.string(),
  message: z.string(),
  path: z.array(z.union([z.string(), z.number()])).optional(),
  /** Facts the app acts on (an `overwrote` notice: table, key, column, previous value, by whom). */
  detail: z.record(z.string(), z.unknown()).optional(),
});
export type Notice = z.infer<typeof noticeSchema>;

// ── defining a command ────────────────────────────────────────────────────────

export interface CommandAnnotations {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
}

/** Who runs a command: the phone's own app, a connected agent. (System jobs run their own code.) */
export type CommandActor = 'app' | 'agent';

export interface CommandDef<I extends z.ZodObject = z.ZodObject, O extends z.ZodObject = z.ZodObject> {
  name: string;
  title: string;
  /** Written for an agent: what it does, when to use it, what comes back. */
  description: string;
  /** Who may call it. An app-only command is never an MCP tool. */
  actors: readonly CommandActor[];
  /** 'both': the phone runs it optimistically and the server authoritatively. 'server': online only. */
  runsOn: 'both' | 'server';
  /** For agents: the tool is offered when the agent has any of these. */
  scopes: readonly AgentScope[];
  input: I;
  output: O;
  annotations: CommandAnnotations;
  /**
   * The phone merges an unsent command with the same key into one (build spec §6.4). Only for
   * commands whose effect is "set these columns of this row".
   */
  coalesceKey?: (input: z.output<I>) => string;
  run(input: z.output<I>, tx: BaseTx): Promise<z.input<O>>;
  /**
   * For a command that answers with the document it wrote: that document as the database holds it.
   * The server calls it after the writes, in their transaction, with a `tx` that reads what they left.
   * Agents' writes without it answer with `saved` (savedAnswerSchema) instead, added by the runner.
   */
  stored?: (out: z.input<O>, tx: BaseTx) => Promise<z.input<O>>;
}

/** How many documents `saved` holds; `savedMore` counts the rest. */
export const SAVED_MAX = 50;

/**
 * What an agent's write left in the database, read back after it in the same transaction, so the agent
 * checks its own work against what is really there. Swole compares nothing and refuses nothing over it.
 */
export const savedAnswerSchema = {
  saved: z
    .array(
      z.object({
        entity: z.string().describe('What it is, e.g. "food_entry", "body_measurement", "template".'),
        id: z.string(),
        version: z.string().nullable().describe('Its version now; null when this deleted it.'),
        document: z.unknown().describe('The whole document as stored now; null when this deleted it.'),
      }),
    )
    .describe('Everything this call changed, read from the database after the write. Check it is what you meant. Empty: nothing changed.'),
  savedMore: z.number().describe(`How many more documents it changed than \`saved\` holds (${SAVED_MAX} at most).`),
};

/** What an agent gets back from a command: its output and, for a write that doesn't answer with the stored document itself, `saved`. */
export const agentOutputSchema = (def: Pick<CommandDef, 'output' | 'annotations' | 'stored'>): z.ZodObject =>
  def.annotations.readOnlyHint || def.stored ? def.output : def.output.extend(savedAnswerSchema);

/**
 * Every write by an agent requires this (the runner refuses one without it): a repeat with the same
 * key returns the first answer, so a retry after an unclear failure (`internal`, a dropped connection)
 * can never write a change twice. The phone's own commands are made exactly once by their sync
 * client's mutation ids instead.
 */
export const idempotencyKeySchema = z
  .string()
  .min(8)
  .max(200)
  .optional()
  .describe('Required. A new unique string for each intended change (a UUID is fine). Retrying with the same key returns the first result and writes nothing again.');

export const versionSchema = z
  .string()
  .describe('The `version` you read. If the document changed since, the call fails with `stale` and nothing is written.');

/** Keeps the literal name so clients get each command's input and output types (`CommandInput<'log_workout'>`). */
export function defineCommand<const N extends string, I extends z.ZodObject, O extends z.ZodObject>(def: CommandDef<I, O> & { name: N }): CommandDef<I, O> & { name: N } {
  return def;
}

/** Writes by agents must say which version they read; the app's own writes are last arrival wins (with an `overwrote` notice). */
export const optionalVersionSchema = versionSchema.optional().describe(
  'The `version` you read. Agents must send it: if the document changed since, the call fails with `stale` and nothing is written.',
);

/**
 * Agents must name the version they read; when one is given the root must still have it. The app
 * may leave it out (its edits are column-level, last arrival wins).
 */
export async function checkVersion(tx: BaseTx, root: string, key: Record<string, unknown>, version: string | undefined | null, entity: string): Promise<void> {
  if (version == null) {
    if (tx.actor.kind === 'agent') throw new CommandError('invalid', 'version: send the version you read', { path: ['version'] });
    return;
  }
  await tx.expectVersion(root as never, key, version, entity);
}

/** `not_found` unless it exists (and, for an archived definition, unless it is still live). */
export function found<T>(row: T | null | undefined, entity: string, id: string, path: (string | number)[]): T {
  if (row == null || (typeof row === 'object' && (row as unknown as { archived_at?: unknown }).archived_at != null))
    throw new CommandError('not_found', `No ${entity.replace(/_/g, ' ')} with id ${id}`, { entity, id, path });
  return row;
}
