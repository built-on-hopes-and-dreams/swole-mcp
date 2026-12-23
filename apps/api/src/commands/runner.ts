// The server runner (build spec §7.3): one function per caller kind, the same commands. Each write
// is one unit of work: sync.begin, the change set row (its idempotency and ordering checks), the
// handler against PgTx, the generic writer, for an agent what is stored now, the outcome on the change set, effects as
// private.jobs rows, commit. The triggers stamp, log, bump versions and queue the live signal.
import { randomUUID } from 'node:crypto';
import {
  APP_ACTOR_NAME,
  CommandError,
  ISSUED_AT_SKEW_MS,
  commandReadClass,
  AGGREGATE_OF_ROOT,
  OWNED_TABLES,
  SAVED_MAX,
  sameJson,
  type AgentScope,
  type CommandDef,
  type CommandErrorBody,
  type Notice,
  type ReadClass,
  type RowTable,
  type SyncMutation,
  type TxActor,
} from '@swole/shared';
import type { Db } from '../db/client.js';
import { PgTx } from '../db/pg-tx.js';
import { begin, readUnit, writeUnit, type Sql, type UnitActor } from '../db/unit.js';
import { flush } from '../db/writer.js';

/** Who is calling, as the API verified it. */
export interface Principal {
  userId: string;
  kind: 'app' | 'agent';
  /** The agent's OAuth client id; null for the app. */
  clientId: string | null;
  /** The name the change log keeps ("Claude"); "Swole app" for the app. */
  name: string;
  /** An agent's grants; empty for the app, which RLS and the commands' actors govern. */
  scopes: readonly AgentScope[];
}


export type RunResult = { ok: true; output: unknown; replayed: boolean; seq: number | null } | { ok: false; status: number; body: CommandErrorBody };

export const STATUS_OF_ERROR: Record<CommandErrorBody['error'], number> = {
  invalid: 400,
  not_found: 404,
  forbidden: 403,
  stale: 409,
  conflict: 409,
  in_progress: 409,
  internal: 500,
};

export const bodyOf = (e: CommandError): CommandErrorBody => ({ error: e.code, message: e.message, detail: { ...e.detail } });
const fail = (e: CommandError): RunResult => ({ ok: false, status: STATUS_OF_ERROR[e.code], body: bodyOf(e) });
const INTERNAL = () =>
  new CommandError('internal', 'Something went wrong in Swole. A write may or may not have been kept: retry with the same idempotencyKey (it never writes twice), or read the data to see.');

const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

interface PgError {
  code?: string;
  constraint_name?: string;
  table_name?: string;
  column_name?: string;
  message: string;
  hint?: string;
}

/**
 * Database refusals as command errors (§7.3). A constraint named `<table>__<column>__<rule>` names
 * the column in `detail.path` and the rule in `detail.reason` (`profiles__username__taken`: the
 * username is someone else's); Postgres's own `<table>_<column>_check` names the column. Anything
 * else (a dropped connection, a serialization failure) is not the caller's doing: null, and it is
 * `internal`.
 */
export function commandErrorOf(e: unknown): CommandError | null {
  if (e instanceof CommandError) return e;
  const pg = e as PgError;
  if (!pg || typeof pg.code !== 'string' || !/^[0-9A-Z]{5}$/.test(pg.code)) return null;
  const table = pg.table_name ?? null;
  const constraint = pg.constraint_name ?? null;
  let column: string | null = pg.column_name ?? null;
  const named = constraint?.match(/^([a-z0-9_]+?)__([a-z0-9_]+?)__([a-z0-9_]+)$/);
  if (named) column = named[2]!;
  else if (constraint && table && constraint.startsWith(`${table}_`) && constraint.endsWith('_check')) column = constraint.slice(table.length + 1, -'_check'.length) || null;
  const detail = { table, constraint, ...(column ? { path: [column] } : {}), ...(named ? { reason: named[3]! } : {}) };
  switch (pg.code) {
    case '23514': // check
    case '23P01': // exclusion
    case '23502': // not null
    case '22001': // too long
    case '22003': // out of range
    case '22007': // bad datetime
    case '22008': // datetime out of range
    case '22P02': // bad text representation
      return new CommandError('invalid', pg.hint ? `${pg.message} (${pg.hint})` : pg.message, detail);
    case '23503':
      return new CommandError('not_found', 'Something it refers to does not exist (or is not yours).', detail);
    case '23505':
      return new CommandError('conflict', 'That already exists.', detail);
    case '42501':
      return new CommandError('forbidden', pg.message, detail);
    default:
      return null;
  }
}

function checkCaller(def: CommandDef, p: Principal): void {
  if (!def.actors.includes(p.kind)) throw new CommandError('forbidden', `${def.name} is not something ${p.kind === 'agent' ? 'an agent' : 'the app'} can do.`);
  if (p.kind === 'agent' && !def.scopes.some((s) => p.scopes.includes(s)))
    throw new CommandError('forbidden', `This agent wasn't given permission for ${def.name}. The user can grant it in the app under Profile, Connected agents.`, {
      needs: [...def.scopes],
    });
}

function parseInput(def: CommandDef, raw: unknown): Record<string, unknown> {
  const parsed = def.input.safeParse(raw ?? {});
  if (!parsed.success) {
    const first = parsed.error.issues[0]!;
    throw new CommandError('invalid', `${first.path.length ? `${first.path.join('.')}: ` : ''}${first.message}`, {
      path: first.path.map((p) => (typeof p === 'symbol' ? String(p) : p)),
      issues: parsed.error.issues.map((i) => ({ path: i.path.map(String), message: i.message })),
    });
  }
  return json(parsed.data) as Record<string, unknown>;
}

const actorOf = (p: Principal, clientId: string | null): UnitActor => ({
  owner: p.userId,
  kind: p.kind,
  id: p.kind === 'agent' ? p.clientId! : (clientId ?? p.userId),
  name: p.name,
  scopes: p.kind === 'agent' ? p.scopes : null,
  clientId: p.kind === 'app' ? clientId : null,
});
const txActor = (a: UnitActor, p: Principal): TxActor => ({ kind: a.kind, id: a.id, name: a.name, scopes: p.scopes });

/** Output with the handler's and the writer's notices, versions filled, parsed by the command's schema. */
async function finish(def: CommandDef, tx: PgTx, out: unknown, extra: Notice[], saved?: Saved): Promise<{ output: Record<string, unknown>; notices: Notice[] }> {
  const o = { ...(out as Record<string, unknown>) };
  const notices = [...((o.notices as Notice[] | undefined) ?? []), ...tx.notices, ...extra];
  if (tx.notices.length || extra.length) {
    if (!Array.isArray(o.notices)) throw new Error(`${def.name} raised notices but its output has no notices field`);
    o.notices = notices;
  }
  const filled = await tx.resolveVersions(o);
  return { output: json({ ...def.output.parse(filled), ...saved }) as Record<string, unknown>, notices };
}

interface Saved {
  saved: { entity: string; id: string; version: string | null; document: unknown }[];
  savedMore: number;
}

/**
 * What an agent's change set left in the database (ADR 0062): each aggregate root it touched (a change
 * to a child row is logged on its root too), whole, as stored now. Read as the agent, so RLS holds.
 */
async function savedBy(sql: Sql, tx: PgTx): Promise<Saved> {
  const roots = await sql<{ tbl: string; row_key: Record<string, unknown>; gone: boolean; total: number }[]>`
    select tbl, row_key, (array_agg(op order by seq desc, ord desc))[1] = 'd' as gone, count(*) over ()::int as total
    from sync.change_rows where owner_id = ${tx.owner} and change_set_id = ${tx.changeId} and tbl = any(${ROOT_TABLES}::text[])
    group by tbl, row_key order by min(seq), min(ord) limit ${SAVED_MAX}`;
  const saved: Saved['saved'] = [];
  for (const r of roots) {
    const { owner_id: _owner, ...key } = r.row_key;
    const aggregate = AGGREGATE_OF_ROOT[r.tbl];
    const id = Object.values(key).map(String).join('/') || tx.owner;
    const now = r.gone ? null : aggregate ? await tx.aggregateEntry(aggregate, key) : await tx.get(r.tbl as RowTable, key).then((row) => row && { value: row, root: row as Record<string, unknown> });
    saved.push({ entity: aggregate ?? r.tbl, id, version: now ? String(now.root.version) : null, document: now?.value ?? null });
  }
  return { saved, savedMore: (roots[0]?.total ?? 0) - roots.length };
}

/**
 * The writes, the change set's outcome and the effects, inside the unit (after the handler ran).
 * Returns the change number the writes took (null when nothing changed).
 */
async function commit(sql: Sql, def: CommandDef, tx: PgTx, out: unknown, o: { baseSeq?: number | null; clientId?: string | null; announce?: () => void }) {
  if (def.annotations.readOnlyHint && tx.staged.length) throw new Error(`${def.name} is read-only but staged writes`);
  const extra = await flush(sql, tx, { baseSeq: o.baseSeq, clientId: o.clientId });
  o.announce?.();
  if (tx.undone.length) {
    await sql`update sync.change_sets set undone_by_id = ${tx.changeId} where owner_id = ${tx.owner} and id = any(${tx.undone}::uuid[])`;
    await sql`update sync.change_sets set undoes_id = ${tx.undone[0]!} where owner_id = ${tx.owner} and id = ${tx.changeId}`;
  }
  for (const e of tx.effects) await sql`insert into private.jobs (owner_id, kind, payload) values (${tx.owner}, ${e.kind}, ${sql.json(e.payload as never)})`;
  // An agent answers for its own work, so it gets what is stored, not the handler's copy; the app's rows come with its next pull.
  const agent = tx.actor.kind === 'agent';
  const after = agent ? new PgTx(sql, tx.owner, tx.now, tx.changeId, tx.actor) : null;
  const answer = after && def.stored ? await def.stored(out as never, after) : out;
  const { output, notices } = await finish(def, tx, answer, extra, after && !def.stored ? await savedBy(sql, after) : undefined);
  const [cs] = await sql<{ seq: string | null }[]>`
    update sync.change_sets set output = ${sql.json(output as never)}, notices = ${sql.json(notices as never)}
    where owner_id = ${tx.owner} and id = ${tx.changeId} returning seq::text as seq`;
  return { output, notices, seq: cs?.seq == null ? null : Number(cs.seq) };
}

const ROOT_TABLES = OWNED_TABLES.filter((t) => !t.root).map((t) => t.name);

/**
 * "<agent> is editing" (ADR 0030): sent on its own connection once the writes are in place and
 * before the commit, naming each aggregate root the change touches and its version before it. Not
 * awaited and never thrown: a hint can't slow or fail a write.
 */
function announcer(db: Db, sql: Sql, a: UnitActor, changeId: string, report: (e: unknown) => void): () => void {
  return () => {
    void (async () => {
      const rows = await sql<{ tbl: string; row_key: Record<string, unknown>; before_version: string | null }[]>`
        select tbl, row_key, (before ->> 'version') as before_version from sync.change_rows
        where owner_id = ${a.owner} and change_set_id = ${changeId} and tbl = any(${ROOT_TABLES}::text[]) order by seq, ord`;
      const docs = new Map<string, { entity: string; id: string; base: string | null }>();
      for (const r of rows) {
        const { owner_id: _owner, ...rest } = r.row_key;
        const id = Object.values(rest).map(String).join('/') || a.owner;
        if (!docs.has(`${r.tbl}/${id}`)) docs.set(`${r.tbl}/${id}`, { entity: r.tbl, id, base: r.before_version });
      }
      if (!docs.size) return;
      await db.begin(async (s) => {
        await begin(s, a, null);
        await s`select sync.signal_editing(${s.json({ by: a.name, docs: [...docs.values()] } as never)})`;
      });
    })().catch(report);
  };
}

/**
 * Runs one command for an agent (any command its grants allow) or for the app (read-only commands:
 * the app's writes are mutations pushed by its sync client, `runMutation`). An agent's write needs an
 * idempotency key: a retry with the same key and input answers with the stored output.
 */
export async function runCommand(db: Db, def: CommandDef, principal: Principal, raw: unknown, o: { report?: (e: unknown) => void; now?: () => Date } = {}): Promise<RunResult> {
  const report = o.report ?? (() => {});
  const now = (o.now ?? (() => new Date()))().toISOString();
  try {
    checkCaller(def, principal);
    const input = parseInput(def, raw);
    const changeId = randomUUID();
    const a = actorOf(principal, null);
    if (def.annotations.readOnlyHint) {
      const output = await readUnit(db, a, async (sql) => {
        const tx = new PgTx(sql, principal.userId, now, changeId, txActor(a, principal));
        const out = await def.run(input as never, tx);
        if (tx.staged.length) throw new Error(`${def.name} is read-only but staged writes`);
        return (await finish(def, tx, out, [])).output;
      });
      return { ok: true, output, replayed: false, seq: null };
    }
    if (principal.kind !== 'agent') throw new CommandError('forbidden', 'The app sends its changes through /v1/sync/push.');
    const key = typeof input.idempotencyKey === 'string' ? input.idempotencyKey : null;
    if (!key) throw new CommandError('invalid', 'idempotencyKey: required for every write', { path: ['idempotencyKey'] });
    try {
      return await writeUnit(db, a, changeId, async (sql) => {
        await sql`select pg_advisory_xact_lock(hashtextextended(${`${a.owner}|agent|${a.id}|${key}`}, 0))`;
        const [prior] = await sql<{ id: string; command: string; input: unknown; output: unknown; seq: string | null }[]>`
          select id, command, input, output, seq::text as seq from sync.change_sets
          where owner_id = ${a.owner} and actor_kind = 'agent' and actor_id = ${a.id} and idempotency_key = ${key}`;
        if (prior) {
          if (prior.command !== def.name || !sameJson(prior.input, input))
            throw new CommandError('conflict', 'This idempotency key was already used for a different call. Use a new key for a new call.', { changeId: prior.id });
          return { ok: true as const, output: prior.output, replayed: true, seq: prior.seq == null ? null : Number(prior.seq) };
        }
        await sql`
          insert into sync.change_sets (owner_id, id, status, actor_kind, actor_id, actor_name, command, input, read_class, idempotency_key, issued_at)
          values (${a.owner}, ${changeId}, 'committed', 'agent', ${a.id}, ${a.name}, ${def.name}, ${sql.json(input as never)}, ${commandReadClass(def)}, ${key}, ${now})`;
        const tx = new PgTx(sql, a.owner, now, changeId, txActor(a, principal));
        const out = await def.run(input as never, tx);
        const done = await commit(sql, def, tx, out, { announce: announcer(db, sql, a, changeId, report) });
        return { ok: true as const, output: done.output, replayed: false, seq: done.seq };
      });
    } catch (e) {
      const ce = commandErrorOf(e);
      if (!ce) throw e;
      await recordRejected(db, a, { changeId: randomUUID(), command: def.name, readClass: commandReadClass(def), input, issuedAt: now, error: bodyOf(ce), key: null }).catch(report);
      throw ce;
    }
  } catch (e) {
    const ce = commandErrorOf(e);
    if (ce) return fail(ce);
    report(e);
    return fail(INTERNAL());
  }
}

interface MutationMeta {
  id: number;
  deviceId: string;
  baseSeq: number;
  groupId: string | null;
}

/**
 * A refused command, kept for the audit log (§8). An agent's keeps no idempotency key, so a retry runs
 * again. A mutation's also advances its client, once (a concurrent retry finds it recorded).
 */
async function recordRejected(
  db: Db,
  a: UnitActor,
  r: { changeId: string; command: string; readClass: ReadClass; input: unknown; issuedAt: string; error: CommandErrorBody; key: string | null; mutation?: MutationMeta },
): Promise<boolean> {
  return writeUnit(db, a, r.changeId, async (sql) => {
    if (r.mutation) {
      const [c] = await sql<{ last: string }[]>`select last_mutation_id::text as last from sync.clients where id = ${a.id} for update`;
      if (!c || Number(c.last) >= r.mutation.id) return false;
      await sql`update sync.clients set last_mutation_id = ${r.mutation.id}, last_push_at = now() where id = ${a.id}`;
    }
    await sql`
      insert into sync.change_sets (owner_id, id, status, actor_kind, actor_id, actor_name, client_id, client_mutation_id, device_id,
                                    command, input, read_class, error, idempotency_key, group_id, base_seq, issued_at)
      values (${a.owner}, ${r.changeId}, 'rejected', ${a.kind}, ${a.id}, ${a.name}, ${r.mutation ? a.id : null}, ${r.mutation?.id ?? null},
              ${r.mutation?.deviceId ?? null}, ${r.command}, ${sql.json((r.input ?? null) as never)}, ${r.readClass}, ${sql.json(r.error as never)}, ${r.key},
              ${r.mutation?.groupId ?? null}, ${r.mutation?.baseSeq ?? null}, ${r.issuedAt})
      on conflict (owner_id, id) do nothing`;
    return true;
  });
}

/** One pushed mutation's outcome (§5.2). */
export interface MutationResult {
  id: number;
  status: 'committed' | 'rejected' | 'duplicate';
  seq?: number | null;
  notices: Notice[];
  error?: CommandErrorBody;
}

/** The client must resend from `expected` (a mutation is missing before this one). */
export class MutationGap extends Error {
  readonly expected: number;
  constructor(expected: number) {
    super(`resend from mutation ${expected}`);
    this.expected = expected;
  }
}
/** The sync client isn't registered (or belongs to someone else). */
export class UnknownClient extends Error {}

export interface ClientRef {
  id: string;
  deviceId: string;
}

/**
 * One mutation from the app's sync client, exactly once (§5.2): its own transaction, ordered by the
 * client's mutation ids under the client row's lock. A refused command is recorded as rejected and
 * advances the client, so one bad mutation never blocks the queue; an infrastructure error throws
 * (the batch stops and the phone retries the same ids).
 */
export async function runMutation(
  db: Db,
  userId: string,
  client: ClientRef,
  m: SyncMutation,
  baseSeq: number,
  o: { commands: (name: string) => CommandDef | undefined; now?: () => Date },
): Promise<MutationResult> {
  const principal: Principal = { userId, kind: 'app', clientId: null, name: APP_ACTOR_NAME, scopes: [] };
  const a = actorOf(principal, client.id);
  const def = o.commands(m.command);
  const now = (o.now ?? (() => new Date()))().getTime();
  try {
    return await writeUnit(db, a, m.changeId, async (sql) => {
      const [c] = await sql<{ last: string }[]>`select last_mutation_id::text as last from sync.clients where id = ${client.id} for update`;
      if (!c) throw new UnknownClient('unregistered client');
      const last = Number(c.last);
      if (m.id <= last) return duplicate(sql, userId, client.id, m.id);
      if (m.id > last + 1) throw new MutationGap(last + 1);
      if (!def) throw new CommandError('invalid', `No command called ${m.command}`, { path: ['command'] });
      checkCaller(def, principal);
      if (Date.parse(m.issuedAt) > now + ISSUED_AT_SKEW_MS) throw new CommandError('invalid', 'issuedAt is in the future: check the phone clock', { path: ['issuedAt'] });
      const input = parseInput(def, m.input);
      const issuedAt = new Date(m.issuedAt).toISOString();
      await sql`
        insert into sync.change_sets (owner_id, id, status, actor_kind, actor_id, actor_name, client_id, client_mutation_id, device_id,
                                      command, input, read_class, group_id, base_seq, issued_at)
        values (${userId}, ${m.changeId}, 'committed', 'app', ${client.id}, ${APP_ACTOR_NAME}, ${client.id}, ${m.id}, ${client.deviceId},
                ${def.name}, ${sql.json(input as never)}, ${commandReadClass(def)}, ${m.groupId ?? null}, ${baseSeq}, ${issuedAt})`;
      const tx = new PgTx(sql, userId, issuedAt, m.changeId, txActor(a, principal));
      const out = await def.run(input as never, tx);
      const done = await commit(sql, def, tx, out, { baseSeq, clientId: client.id });
      await sql`update sync.clients set last_mutation_id = ${m.id}, last_push_at = now() where id = ${client.id}`;
      return { id: m.id, status: 'committed' as const, seq: done.seq, notices: done.notices };
    });
  } catch (e) {
    if (e instanceof MutationGap || e instanceof UnknownClient) throw e;
    const ce = commandErrorOf(e);
    if (!ce) throw e;
    const error = bodyOf(ce);
    const issuedAt = new Date(Math.min(Date.parse(m.issuedAt) || now, now)).toISOString();
    // A command the server doesn't know may carry anything: only the app reads it.
    const readClass = def ? commandReadClass(def) : 'private';
    const recorded = await recordRejected(db, a, { changeId: m.changeId, command: m.command, readClass, input: m.input, issuedAt, error, key: null, mutation: { id: m.id, deviceId: client.deviceId, baseSeq, groupId: m.groupId ?? null } });
    // A concurrent retry recorded it first: answer with what is stored, as for any repeat.
    if (!recorded) return readUnit(db, a, (sql) => duplicate(sql, userId, client.id, m.id));
    return { id: m.id, status: 'rejected', notices: [], error };
  }
}

/** The stored outcome of a mutation already processed. */
async function duplicate(sql: Sql, owner: string, clientId: string, id: number): Promise<MutationResult> {
  const [r] = await sql<{ status: string; seq: string | null; notices: Notice[]; error: CommandErrorBody | null }[]>`
    select status, seq::text as seq, notices, error from sync.change_sets where owner_id = ${owner} and client_id = ${clientId} and client_mutation_id = ${id}`;
  if (!r) return { id, status: 'duplicate', seq: null, notices: [] };
  return { id, status: 'duplicate', seq: r.seq == null ? null : Number(r.seq), notices: r.notices, ...(r.error ? { error: r.error } : {}) };
}
