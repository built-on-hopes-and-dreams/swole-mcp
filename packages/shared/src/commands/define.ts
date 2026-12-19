/**
 * The command registry's building blocks (docs/decisions/0026-mcp-first-commands.md).
 *
 * A command is one action an agent can take: a strict input schema, an output schema, the
 * permission it needs and a handler. Handlers never touch a database: they read through
 * `CommandContext` and stage whole documents; the API's runner validates and commits them in one
 * transaction. The MCP tools and the REST routes are generated from the list in `index.ts`.
 */
import { z } from 'zod';
import type { CustomExercise, Exercise, ExercisePref } from '../exercises.ts';
import type { Routine } from '../routines.ts';
import type { SyncEntity } from '../sync.ts';
import type { Template } from '../templates.ts';
import type { UnitPrefs } from '../units.ts';
import type { Workout } from '../workout.ts';
import type { PrivacySettings, Share } from '../social.ts';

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
 * The write permission each kind of document needs. The runner checks every staged write against
 * it. Null: no agent may ever write it, whatever it was granted (a share speaks to other people,
 * ADR 0029).
 */
export const SCOPE_OF_ENTITY: Record<SyncEntity, WriteScope | null> = {
  workout: 'write:workouts',
  template: 'write:templates',
  routine: 'write:routines',
  exercise: 'write:exercises',
  exercise_pref: 'write:exercises',
  share: null,
};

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
 * Why a command failed. Nothing was written, except where `integrity` says `detail.kept` or the
 * code is `internal`.
 * - invalid: the input breaks a rule (the path says where).
 * - not_found: a document it names doesn't exist (or was deleted).
 * - stale: the document changed since the version the agent read; read it again.
 * - conflict: the call contradicts what exists (an idempotency key reused, a change already undone).
 * - forbidden: the agent wasn't given the permission this needs.
 * - in_progress: the workout is running on the phone; it can be changed once it's finished.
 * - integrity: what was stored differs from what was sent. Found inside the save: nothing was
 *   kept. Found when the answer was checked after the save: `detail.kept` is true, the change was
 *   saved, and the document should be read again before anyone relies on it.
 * - internal: Swole failed. A write may or may not have been kept: retry with the same
 *   idempotency key (it never writes twice), or read the document to see.
 */
export const COMMAND_ERROR_CODES = ['invalid', 'not_found', 'stale', 'conflict', 'forbidden', 'in_progress', 'integrity', 'internal'] as const;
export type CommandErrorCode = (typeof COMMAND_ERROR_CODES)[number];

export interface CommandErrorDetail {
  /** Where in the input, e.g. ["exercises", 0, "sets", 2, "values", "load"]. */
  path?: (string | number)[];
  entity?: SyncEntity;
  id?: string;
  /** The current version, for `stale`. */
  version?: string | null;
  /** For `integrity`: true when the change was saved and only the answer about it is in doubt. */
  kept?: boolean;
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
});
export type Notice = z.infer<typeof noticeSchema>;

// ── documents as commands read them ───────────────────────────────────────────

export interface DocOf {
  workout: Workout;
  exercise: CustomExercise;
  exercise_pref: ExercisePref;
  template: Template;
  routine: Routine;
  share: Share;
}

/** A stored document with its version (its `updatedAt` to the millisecond, as stored). */
export interface Loaded<E extends SyncEntity> {
  id: string;
  doc: DocOf[E];
  version: string;
  deleted: boolean;
}

export interface WorkoutQuery {
  /** Started strictly before this time. */
  before?: string;
  /** Started at or after this time. */
  after?: string;
  /** Only workouts with this exercise. */
  exerciseId?: string;
  /** Only workouts started for this routine. */
  routineId?: string;
  /** Only finished ones (the phone's running workout is never shown as finished). */
  finishedOnly?: boolean;
  /** Newest first; null = all. */
  limit?: number | null;
}

/** A page of the audit log: newest first, strictly older than `before` (time, then id). */
export interface ChangesQuery {
  limit: number;
  before?: { at: string; id: string } | null;
  /** Only this agent's changes. */
  clientId?: string | null;
}

/** One audit row: a committed command and every document before and after it. */
export interface AgentChange {
  id: string;
  clientId: string | null;
  clientName: string;
  command: string;
  input: unknown;
  createdAt: string;
  undoneAt: string | null;
  undoes: string | null;
  changes: {
    entity: SyncEntity;
    id: string;
    before: unknown;
    beforeDeleted: boolean | null;
    beforeVersion: string | null;
    after: unknown;
    afterDeleted: boolean;
    afterVersion: string;
  }[];
}

export interface CommandProfile {
  bodyMassKg: number | null;
  statureM: number | null;
  sex: string | null;
  birthDate: string | null;
  units: UnitPrefs | null;
  /** Your own privacy and sharing settings (read only: agents never change them or see friends' data). */
  privacy: PrivacySettings;
}

/** What a handler can do. Reads go to the database; writes are only staged. */
export interface CommandContext {
  /** The time of this command: every document it writes is stamped with it. */
  readonly now: string;
  /** A new random UUID. */
  uuid(): string;
  get<E extends SyncEntity>(entity: E, id: string, o?: { withDeleted?: boolean }): Promise<Loaded<E> | null>;
  list<E extends SyncEntity>(entity: E, o?: { withDeleted?: boolean }): Promise<Loaded<E>[]>;
  workouts(q: WorkoutQuery): Promise<Loaded<'workout'>[]>;
  /** The shared catalogue (live rows), as the phone gets it. */
  catalog(): Promise<readonly Exercise[]>;
  profile(): Promise<CommandProfile>;
  /** The audit log, newest first. */
  changes(q: ChangesQuery): Promise<AgentChange[]>;
  change(id: string): Promise<AgentChange | null>;
  /** Stage a document write. `expect` is the version it replaces, or null for a new document. */
  put<E extends SyncEntity>(entity: E, doc: DocOf[E], expect: string | null): void;
  /** Stage a delete (the document is kept and marked deleted). */
  remove(entity: SyncEntity, id: string, expect: string): void;
  /** This command reverts `changeId` (marked undone in the same transaction). */
  undoes(changeId: string): void;
  /** Tell the agent something that isn't an error. The runner adds these to the output's `notices`. */
  notice(n: Notice): void;
}

// ── defining a command ────────────────────────────────────────────────────────

export interface CommandAnnotations {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
}

export interface CommandDef<I extends z.ZodObject = z.ZodObject, O extends z.ZodObject = z.ZodObject> {
  name: string;
  title: string;
  /** Written for an agent: what it does, when to use it, what comes back. */
  description: string;
  /** The tool is offered when the agent has any of these. */
  scopes: readonly AgentScope[];
  input: I;
  output: O;
  annotations: CommandAnnotations;
  run(input: z.output<I>, ctx: CommandContext): Promise<z.input<O>>;
}

/**
 * Every write command requires this: a repeat with the same key returns the first answer. Required,
 * not optional, so a retry after an unclear failure (`internal`, a dropped connection) can never
 * write a change twice.
 */
export const idempotencyKeySchema = z
  .string()
  .min(8)
  .max(200)
  .describe('A new unique string for each intended change (a UUID is fine). Retrying with the same key returns the first result and writes nothing again.');

export const versionSchema = z
  .string()
  .describe('The `version` you read. If the document changed since, the call fails with `stale` and nothing is written.');

/** Keeps the literal name so clients get each command's input and output types (`CommandInput<'log_workout'>`). */
export function defineCommand<const N extends string, I extends z.ZodObject, O extends z.ZodObject>(def: CommandDef<I, O> & { name: N }): CommandDef<I, O> & { name: N } {
  return def;
}

/** Throws `not_found` unless the document exists and isn't deleted. */
export function live<E extends SyncEntity>(found: Loaded<E> | null, entity: E, id: string, path: (string | number)[]): Loaded<E> {
  if (!found || found.deleted) throw new CommandError('not_found', `No ${entity.replace('_', ' ')} with id ${id}`, { entity, id, path });
  return found;
}

/** Throws `stale` unless the agent's version is the current one. */
export function sameVersion(found: Loaded<SyncEntity>, version: string, entity: SyncEntity): void {
  if (found.version !== version)
    throw new CommandError('stale', `The ${entity.replace('_', ' ')} changed since version ${version}. Read it again and retry with the new version.`, {
      entity,
      id: found.id,
      version: found.version,
      path: ['version'],
    });
}
