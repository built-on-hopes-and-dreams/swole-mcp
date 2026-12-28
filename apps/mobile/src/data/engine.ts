/**
 * The phone's sync engine (build spec §5, §6; ADRs 0048, 0049): one write path for the app.
 *
 * - `run(command, input)`: the shared handler runs on the mirror (`LocalTx`) in one SQLite transaction;
 *   its writes are applied at once (the screen shows them), recorded for the rebuild and for Undo, and
 *   queued as a mutation with the next client mutation id. A command with a coalesce key merges into an
 *   unsent one with the same key. `dryRun` answers the notices without writing.
 * - `sync()`: push the queue in order (exactly once, by mutation id), then pull the change log from the
 *   cursor, a page per SQLite transaction: rows a pending command touched go to `_shadow` (the server's
 *   truth), every other row straight into the mirror; acknowledged mutations leave the queue and each
 *   key they touched is rebuilt from shadow plus what is still pending. A refused command flips to the
 *   server's truth and is listed under "Couldn't sync"; a row left pointing at something gone is
 *   parked and its command marked `conflicted` ("Waiting on sync").
 * - Snapshot on first sync, after an update that changed the mirror (data/upgrade.ts), and when the server's log no longer reaches the cursor; the device catalogue
 *   (`cat`) is brought up to the release a page names before the page is applied.
 * - Listeners hear table names after each commit, so every screen reading a table re-reads (useLocal,
 *   useRows); `onApplied` hands pulled rows (who wrote them, which columns) to the live marks.
 *
 * RN-free: the SQLite connection, the transport, the clock and ids come in, so tests run it on Node.
 */
import {
  AGGREGATES,
  APP_ACTOR_NAME,
  CATALOG_DOMAINS,
  CommandError,
  OWNED_TABLES,
  SYNC_PROTOCOL,
  SYNC_PUSH_MAX,
  canonicalInstant,
  commandByName,
  registered,
  type AggregateName,
  type CatalogDomain,
  type CommandDef,
  type CommandErrorBody,
  type DomainOf,
  type Notice,
  type Order,
  type Rec,
  type SyncPullResponse,
  type SyncPushRequest,
  type SyncPushResponse,
  type SyncRegister,
  type SyncSnapshotPlace,
  type SyncSnapshotResponse,
  type Where,
} from '@swole/shared';
import { applyRelease, catalogRev, forgetCatalogRevs, type CatalogRelease } from './catalog';
import { MIRROR_TABLES } from './mirror.gen';
import { completeRow, deleteStored, fromStored, keyColumns, keyFromText, keyText, storableColumns, storedRow, toStored, upsertStored } from './rows';
import { createSnapshotStaging, dropSnapshotStaging, readMeta, stagingTable, writeMeta } from './schema';
import { sqliteFailure, type SqlDb, type SqlValue } from './sqlite';
import { LocalStore, LocalTx, ReadingTx } from './store';
import { LocalWriter, referencingRows, referrersOf } from './writer';

// ── the server, as the engine needs it ─────────────────────────────────────────────────────────

/**
 * How the engine calls its server. Every call gets a signal that aborts it when the engine ends its
 * server calls (the user's data is closing) or when the server hasn't answered in SERVER_CALL_TIMEOUT_MS;
 * the engine stops waiting at that moment whether or not the call heeds the signal.
 */
export interface SyncTransport {
  register(body: SyncRegister, o: ServerCall): Promise<{ clientId: string; lastMutationId: number }>;
  push(body: SyncPushRequest, o: ServerCall): Promise<SyncPushResponse>;
  pull(q: { clientId: string; cursor: number }, o: ServerCall): Promise<SyncPullResponse>;
  snapshot(q: { from: SyncSnapshotPlace | null; s: number | null }, o: ServerCall): Promise<SyncSnapshotResponse>;
  catalog(domain: CatalogDomain, since: number, o: ServerCall): Promise<CatalogRelease>;
}

/** What each server call is given: the signal that aborts it. */
export interface ServerCall {
  signal: AbortSignal;
}

/**
 * How long the engine waits for one server call's answer. React Native's HTTP client (OkHttp, no call
 * timeout) would wait for ever on a connection that went quiet, and a sync waiting for ever holds the
 * sync lock (every later sync joins it) and the user's data lease (a background run). The API runs on
 * Render's free plan, whose service sleeps when idle and takes up to about a minute to wake: 90 s lets
 * a waking server answer and still ends a dead call.
 */
export const SERVER_CALL_TIMEOUT_MS = 90_000;

/** What a transport throws: `status` 0 got no answer (never reached the server, or no answer in time); `code` is the API's reason. */
export interface TransportError {
  status: number;
  code?: string;
  message?: string;
}
const failure = (e: unknown): TransportError | null =>
  e && typeof e === 'object' && typeof (e as TransportError).status === 'number' ? (e as TransportError) : null;

// ── what the engine tells its users ────────────────────────────────────────────────────────────

/** Who wrote a pulled row (the change log's actor). */
export interface Author {
  kind: 'app' | 'agent' | 'system';
  name: string;
  clientId?: string | null;
}

/** One pulled row as applied (or shadowed), with the mirror's row before and after it. */
export interface AppliedRow {
  tbl: string;
  /** The registry key (owner_id included). */
  key: Rec;
  op: 'upsert' | 'delete';
  /** Changed columns of an update; null for an insert or a delete. */
  cols: string[] | null;
  by: Author;
  seq: number;
  /** This phone's own push. */
  own: boolean;
  before: Rec | null;
  after: Rec | null;
}

/** A pushed mutation's answer (the server's), as the queue keeps it until a pull acknowledges it. A refusal always says why. */
export type MutationAnswer =
  | { status: 'committed'; seq: number | null; notices: Notice[] }
  | { status: 'rejected'; seq: number | null; notices: Notice[]; error: CommandErrorBody };

/**
 * engine.online's answer when the server committed the command but its rows haven't reached the phone
 * (the pull failed, and once more): the change is saved and shows with a later sync, so its caller
 * treats it as done (a username is locked) and never sends another.
 */
export class SavedNotShownError extends Error {
  constructor() {
    super("Saved, but it isn't showing on this phone yet. It will once you're back online.");
    this.name = 'SavedNotShownError';
  }
}

/**
 * What the engine throws once it is stopped (its user's data is closing or closed, ADR 0058): a command
 * or a read that comes after the stop, from a screen or a service that outlived it. Work already under
 * way when the stop came finishes first; the stop waits for it.
 */
export class EngineStoppedError extends Error {
  constructor() {
    super("This account's data on the phone is closed");
    this.name = 'EngineStoppedError';
  }
}

/** A server call that got no answer in SERVER_CALL_TIMEOUT_MS: a transport failure with status 0, code `timeout`. */
export class ServerTimeoutError extends Error implements TransportError {
  readonly status = 0;
  readonly code = 'timeout';
  constructor() {
    super(`The server didn't answer within ${SERVER_CALL_TIMEOUT_MS / 1000} s`);
    this.name = 'ServerTimeoutError';
  }
}

/** A server call begun before the phone's connection was a new one: its own is gone, so no answer comes. Fails as offline does. */
export class ConnectionLostError extends Error implements TransportError {
  readonly status = 0;
  constructor() {
    super('The connection this call was on is gone');
    this.name = 'ConnectionLostError';
  }
}

/** A command the server refused: shown under "Couldn't sync" with Try again and Discard. */
export interface RejectedChange {
  changeId: string;
  command: string;
  input: unknown;
  error: CommandErrorBody;
  at: string;
}

export type SyncFault = 'silent' | 'server' | 'refused' | 'phone';
const faultOf = (e: unknown): SyncFault | null => {
  if (e == null) return null;
  const f = failure(e);
  return !f ? 'phone' : f.status === 0 ? 'silent' : f.status >= 500 ? 'server' : 'refused';
};

export interface SyncStatus {
  /** Commands not yet acknowledged. */
  pending: number;
  /** Of those, the ones whose preview points at something gone ("Waiting on sync"). */
  conflicted: number;
  rejected: number;
  /** The server is too new for this app (426, ADR 0085): nothing syncs until it is updated. The queue is kept. */
  upgradeRequired: boolean;
  /** The last sync's failure, null after a good one. */
  lastError: string | null;
  /**
   * The last sync failed because a server call got no answer within SERVER_CALL_TIMEOUT_MS
   * (ServerTimeoutError): the phone reached out but nothing came back, as opposed to offline.
   */
  timedOut: boolean;
  /**
   * What the last sync failed at, null after a good one: no answer (`silent`), a server in trouble (`server`,
   * 5xx, as while it wakes), an answer that says no (`refused`), or the phone's own storage (`phone`).
   */
  fault: SyncFault | null;
  /** A snapshot is filling the mirror (first sign-in, or the log no longer reaches the cursor). */
  snapshotting: boolean;
}

export interface RunResult<O = unknown> {
  output: O;
  notices: Notice[];
  /** The change to name for Undo; null for a read or a dry run, or when nothing was written. */
  changeId: string | null;
}

/** A server-only command's answer (`Engine.online`): the server ran it, and its rows are in the mirror. */
export interface OnlineResult {
  changeId: string;
  /** The change number its writes took; null when it changed nothing. */
  seq: number | null;
  notices: Notice[];
}

export interface RunOptions {
  groupId?: string;
  dryRun?: boolean;
  changeId?: string;
}

/** One command of `Engine.runAll`. */
export interface GroupCommand {
  name: string;
  input: unknown;
  changeId?: string;
}

export interface Engine {
  readonly owner: string;
  readonly clientId: string;
  /** The user's file, for the phone-only caches (`exercise_stats`, `stats_dirty`, `exercise_vectors`). Never write the mirror with it. */
  readonly sql: SqlDb;
  /**
   * Runs a command optimistically and queues it (build spec §6.4). `changeId`: the id the caller minted
   * for the change, so it can show the rows the command will make (`commandUuid(changeId, n)`) before
   * it has run (start_workout on the frame it is tapped, ADR 0003).
   */
  run<O = unknown>(name: string, input: unknown, o?: RunOptions): Promise<RunResult<O>>;
  /**
   * Runs several commands as one: one SQLite transaction, so on the phone either every one applies or
   * none does (an editor's save never half-lands). Each is still its own mutation, in `groupId`, sent
   * and answered on its own; a refusal at the server lists that part under "Couldn't sync".
   * `changeId`: as for `run`, so a later command can name the rows an earlier one makes.
   */
  runAll(commands: readonly GroupCommand[], o?: { groupId?: string }): Promise<RunResult[]>;
  /**
   * Runs a read-only command on the mirror (a `get_day`, a `list_body`): no transaction, nothing
   * queued. Answers its output and the tables it read, so a screen can follow them (data/query.ts).
   */
  query<O = unknown>(name: string, input: unknown): Promise<{ output: O; tables: string[] }>;
  /**
   * Queues a command the phone can't preview (undoing an agent's change: the phone's own log doesn't
   * hold it). It is pushed in order like any other; its rows arrive with the pull, and a refusal is
   * listed under "Couldn't sync".
   */
  queue(name: string, input: unknown): Promise<string>;
  /** Undoes a change (an editor save's whole group): the same command agents use. */
  undo(changeId: string): Promise<RunResult>;
  /**
   * A server-only command (`runsOn: 'server'`: the phone can't run its handler, for instance a username
   * that must be unique across accounts). It is this client's next numbered mutation, like any other
   * (one order, exactly once, an app change set in the log), numbered only once a sync has just reached
   * the server, and sent at once. It resolves when the server has run it and the pull has brought its
   * rows; a refusal is thrown as a CommandError for the caller to show (it is not listed under "Couldn't
   * sync"). Out of reach before it is numbered: the sync's failure is thrown and nothing is kept. The
   * connection lost after: that failure is thrown, the mutation stays queued for the next sync (the
   * server may already have it; a retry of the same mutation never writes twice), and a later refusal
   * is listed like any other command's. Committed but its rows not pulled: one more sync, and if they
   * still haven't arrived, SavedNotShownError (the change is saved; its caller must not send another).
   */
  online(name: string, input: unknown): Promise<OnlineResult>;
  /** Inputs of a command's changes the server has saved but whose rows haven't reached this phone (oldest first; heard on `_pending`): after SavedNotShownError, and across restarts. */
  savedNotShown(name: string): unknown[];
  /** The owner's rows of a table (name `owner_id` for the catalogue's), synchronously. */
  read(table: string, where?: Where, order?: Order, limit?: number): Rec[];
  /** An aggregate's domain object and stored root row, synchronously. */
  aggregate<A extends AggregateName>(a: A, key: Rec, o?: { owner?: string }): { value: DomainOf<A>; root: Rec } | null;
  /** Many aggregates at once (one query per table): roots matching `where`, in `order`. */
  aggregates<A extends AggregateName>(a: A, where?: Where, order?: Order, o?: { owner?: string; limit?: number }): { value: DomainOf<A>; root: Rec }[];
  /** A new id (a group of commands an editor's save sends, a draft's own rows). */
  uuid(): string;
  /** The engine's clock (the time a command run now is issued at). */
  now(): Date;
  /** The finished workouts' revision: it moves with every write touching a finished workout, never with the running one's ticks (ADR 0046). Kept in memory. */
  finishedRev(): number;
  /** The release of a catalogue domain the device holds (it changes with every release applied). */
  catalogRev(domain: CatalogDomain): number;
  /** Resolves once every command started so far has run on the phone (tests; a step that must follow them). */
  settled(): Promise<void>;
  /** Re-render hooks: `fn` runs after a commit that changed any of these tables. */
  subscribe(tables: readonly string[], fn: () => void): () => void;
  version(tables: readonly string[]): string;
  /** Push, then pull to the head. Never throws: failures land in `status().lastError`. */
  sync(): Promise<void>;
  /**
   * The phone's connection is a new one (lib/connection.ts): ends the server calls begun before, whose connection is gone (a sync joins the one
   * under way, so it would wait with it, up to SERVER_CALL_TIMEOUT_MS), then syncs; one under way goes on over the new
   * connection, and who waits for it with it. What such a call sent may have
   * arrived: it goes again under the same mutation ids, which never write twice.
   */
  reconnected(): Promise<void>;
  /** A sync soon: pushes during a session are batched (at most one every PUSH_BATCH_MS). */
  kick(): void;
  /** The live signal (§5.8): pull when it names a change past the cursor that another writer made. */
  signal(p: { seq: number; clientId: string | null }): void;
  status(): SyncStatus;
  /**
   * What the server refused, newest first, for "Couldn't sync". A change the user had already undone
   * here is not listed, nor is its undo (the server never made it), unless the undo was refused for
   * another part of the same save: then both are.
   */
  rejected(): RejectedChange[];
  /** Runs a refused command's input again (a new command); it leaves the list when that succeeds locally. */
  retry(changeId: string): Promise<RunResult>;
  discard(changeId: string): void;
  /**
   * "Waiting on sync": commands whose preview the mirror can't show (what they change went, here or on
   * the server), oldest first. Their rows are out of the mirror, so they are listed, not marked on a row.
   */
  conflicted(): { changeId: string; command: string }[];
  /** Whether this phone's own commands issued after `since` wrote that row (sent or not, kept 90 days; undone ones don't count). */
  changedHereSince(tbl: string, key: Rec, since: string): boolean;
  /** The last version of a root another writer made (an agent, another phone), for editors. */
  foreignVersion(root: string, key: Rec): { version: number; by: Author } | null;
  /** Pulled rows, after their page commits. `quiet`: the first sync (old versions, not edits now). */
  onApplied(fn: (rows: readonly AppliedRow[], o: { quiet: boolean }) => void): () => void;
  /** A pushed command's answer (its notices: `overwrote`, `renamed`), as soon as it comes. */
  onAnswer(fn: (changeId: string, answer: MutationAnswer) => void): () => void;
  /**
   * Changes that just joined "Couldn't sync", as the mirror goes back to the server's rows: what the user
   * saw saved is not. The one place a refusal is told, so none can pass unseen.
   */
  onRefused(fn: (refused: readonly RejectedChange[]) => void): () => void;
  /** Editor drafts (phone-only). */
  drafts: {
    get<T>(kind: string, id: string): T | null;
    put(kind: string, id: string, value: unknown): void;
    remove(kind: string, id: string): void;
  };
  /**
   * Ends the engine's server calls for good (the user data host, the moment a user's data must close,
   * beside the halts of its holders): the call in flight is aborted and the sync waiting on it ends
   * there, its answer unread; no sync or timer starts again, and engine.online throws
   * EngineStoppedError. Commands and reads still run on the phone, so a screen's last writes land.
   */
  endServerCalls(): void;
  /**
   * Stops the engine for good (the user data host, before it closes the file): ends the server calls,
   * refuses new work, and resolves once the work already under way (a command, a page being applied)
   * has finished. From then on, even when that work failed (the stop rejects with its error), every
   * call that would touch the file throws EngineStoppedError.
   */
  stop(): Promise<void>;
}

export interface EngineDeps {
  /** The user's database, prepared (prepareUserDb) with the catalogue attached as `cat` (prepareCatalog). */
  sql: SqlDb;
  owner: string;
  transport: SyncTransport;
  device: { id: string; platform: SyncRegister['platform']; name: string; appVersion: string };
  uuid: () => string;
  now?: () => Date;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (t: unknown) => void;
  log?: (message: string, e?: unknown) => void;
}

/** What a reader of one kind of editor draft subscribes to: a draft's write is heard by readers of its kind alone. */
export const draftsTable = (kind: string) => `drafts:${kind}`;

/** Pushes during a session go at most this often (build spec §6.4). */
export const PUSH_BATCH_MS = 2_000;
/** The phone keeps its own changes for Undo as long as the server keeps app change sets. */
const UNDO_KEEP_MS = 90 * 24 * 60 * 60_000;

const RANK = new Map(OWNED_TABLES.map((t) => [t.name, t.rank]));
const rankOf = (t: string) => RANK.get(t) ?? 0;
const WORKOUT_TABLES = new Set([AGGREGATES.workout.root, ...AGGREGATES.workout.children]);
const isRoot = (t: string) => !registered(t).root;
const json = (v: unknown) => JSON.stringify(v);

export function createEngine(deps: EngineDeps): Engine {
  const { owner } = deps;
  // Stopping (ADR 0058), in two steps: `serverCallsEnded` ends every server call (endServerCalls);
  // `stopping` then refuses new work, and `closed` follows once the work under way is done, from when
  // the file is not touched (the host closes it next).
  let serverCallsEnded = false;
  let stopping = false;
  let closed = false;
  const sql = closedAfterStop(deps.sql, () => closed);
  const now = deps.now ?? (() => new Date());
  const later = deps.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
  const cancel = deps.clearTimeout ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));

  // ── server calls ─────────────────────────────────────────────────────────────────────────────
  /** Each call in flight, by the function that ends it with an error (and aborts it). */
  const inFlight = new Set<(e: unknown) => void>();
  /**
   * One server call: aborted, and its wait ended with EngineStoppedError, when the server calls end;
   * ended with ServerTimeoutError when no answer came in SERVER_CALL_TIMEOUT_MS. A late answer is not read.
   */
  let probeN = 0;
  function serverCall<T>(call: (o: ServerCall) => Promise<T>, name = ''): Promise<T> {
    const n = ++probeN;
    const began = Date.now();
    const said = (how: string) => console.log(`PROBE call ${n} ${name} ${how} ${Date.now() - began}ms`);
    said('starts');
    if (serverCallsEnded) return Promise.reject(new EngineStoppedError());
    const controller = new AbortController();
    return new Promise<T>((resolve, reject) => {
      const settle = (): boolean => {
        if (!inFlight.delete(end)) return false;
        cancel(deadline);
        said('ends');
        return true;
      };
      const end = (e: unknown) => {
        if (!settle()) return;
        said(`ended by ${e instanceof Error ? e.name : 'other'}`);
        reject(e);
        controller.abort();
      };
      inFlight.add(end);
      const deadline = later(() => end(new ServerTimeoutError()), SERVER_CALL_TIMEOUT_MS);
      Promise.resolve()
        .then(() => call({ signal: controller.signal }))
        .then(
          (v) => settle() && resolve(v),
          (e: unknown) => settle() && reject(e),
        );
    });
  }
  const t = deps.transport;
  const transport = {
    register: (b: SyncRegister) => serverCall((o) => t.register(b, o), 'register'),
    push: (b: SyncPushRequest) => serverCall((o) => t.push(b, o), 'push'),
    pull: (q: { clientId: string; cursor: number }) => serverCall((o) => t.pull(q, o), 'pull'),
    snapshot: (q: { from: SyncSnapshotPlace | null; s: number | null }) => serverCall((o) => t.snapshot(q, o), 'snapshot'),
    catalog: (d: CatalogDomain, since: number) => serverCall((o) => t.catalog(d, since, o), 'catalog'),
  };
  const log = deps.log ?? ((m, e) => console.warn(`[sync] ${m}`, e ?? ''));
  const store = new LocalStore(sql, owner);

  let clientId = readMeta(sql, 'client_id');
  if (!clientId) {
    clientId = deps.uuid();
    writeMeta(sql, 'client_id', clientId);
  }
  const me = clientId;
  const actor = { kind: 'app' as const, id: me, name: APP_ACTOR_NAME, scopes: [] };

  // ── listeners ────────────────────────────────────────────────────────────────────────────────
  const versions = new Map<string, number>();
  const listeners = new Map<string, Set<() => void>>();
  const appliedFns = new Set<(rows: readonly AppliedRow[], o: { quiet: boolean }) => void>();
  const refusedFns = new Set<(refused: readonly RejectedChange[]) => void>();
  const answerFns = new Set<(changeId: string, a: MutationAnswer) => void>();
  /**
   * Server-only commands whose caller is waiting for the answer (engine.online), by change id. Held in
   * memory, never stored: once the app is killed no caller is left, so a refusal acknowledged after a
   * restart is listed under "Couldn't sync" like any other command's.
   */
  const awaited = new Set<string>();
  const safely = (f: () => void) => {
    try {
      f();
    } catch (e) {
      log('a listener failed', e);
    }
  };
  // The finished workouts' revision (schema.ts finished_rev), read once per commit that wrote a workout table, never per reader.
  const readFinishedRev = () => sql.getFirstSync<{ n: number }>('SELECT n FROM finished_rev WHERE id = 1')!.n;
  let finishedRev = readFinishedRev();
  const notify = (tables: Iterable<string>) => {
    const fns = new Set<() => void>();
    let workouts = false;
    for (const t of tables) workouts ||= WORKOUT_TABLES.has(t);
    if (workouts) finishedRev = readFinishedRev();
    for (const t of tables) {
      versions.set(t, (versions.get(t) ?? 0) + 1);
      listeners.get(t)?.forEach((f) => fns.add(f));
    }
    fns.forEach(safely);
  };

  // ── one SQLite transaction at a time ─────────────────────────────────────────────────────────
  let chain: Promise<unknown> = Promise.resolve();
  const locked = <T>(fn: () => Promise<T> | T): Promise<T> => {
    // Work asked for before a stop still runs (the stop waits for it); after it, none is taken.
    if (stopping) return Promise.reject(new EngineStoppedError());
    const p = chain.then(fn, fn) as Promise<T>;
    chain = p.catch(() => {});
    return p;
  };
  /** BEGIN … COMMIT around `fn` (under the lock); rolls back on a throw. Returns what fn returns. */
  const transaction = <T>(fn: () => Promise<T> | T): Promise<T> =>
    locked(async () => {
      sql.execSync('BEGIN IMMEDIATE');
      try {
        sql.execSync('PRAGMA defer_foreign_keys = ON');
        const out = await fn();
        sql.execSync('COMMIT');
        return out;
      } catch (e) {
        try {
          sql.execSync('ROLLBACK');
        } catch {}
        throw e;
      }
    });

  const cursor = () => store.cursor();
  let upgradeRequired = false;
  let lastError: string | null = null;
  /** What the last sync failed with (a transport failure as thrown), null after a good one. */
  let lastFailure: unknown = null;
  let snapshotting = false;

  const nextMutationId = () => {
    const n = Number(readMeta(sql, 'mutation_id') ?? 0) + 1;
    writeMeta(sql, 'mutation_id', String(n));
    return n;
  };

  // ── run (§6.4) ───────────────────────────────────────────────────────────────────────────────

  function commandFor(name: string): CommandDef {
    const def = commandByName(name);
    if (!def) throw new CommandError('invalid', `No command called ${name}`, { path: ['command'] });
    if (!def.actors.includes('app')) throw new CommandError('forbidden', `${name} isn't one of the app's commands`);
    return def;
  }

  function parse(def: CommandDef, input: unknown): unknown {
    const p = def.input.safeParse(input ?? {});
    if (p.success) return p.data;
    const i = p.error.issues[0]!;
    throw new CommandError('invalid', `${i.path.join('.')}: ${i.message}`, { path: i.path.map((x) => (typeof x === 'symbol' ? String(x) : x)) });
  }

  const noticesOf = (out: unknown, tx: LocalTx): Notice[] => [...(((out as { notices?: Notice[] } | null)?.notices) ?? []), ...tx.notices];

  /** An unsent mutation this command may merge into: same key and group, and no later command wrote the same rows. */
  function coalesceTarget(key: string, groupId: string | null, keys: { tbl: string; rowKey: string }[]): { id: number; change_id: string } | null {
    const m = sql.getFirstSync<{ id: number; change_id: string; group_id: string | null }>(
      `SELECT id, change_id, group_id FROM _pending WHERE coalesce_key = ? AND state = 'queued' AND result IS NULL ORDER BY id DESC LIMIT 1`,
      key,
    );
    if (!m || (m.group_id ?? null) !== groupId) return null;
    for (const k of keys) {
      const later = sql.getFirstSync('SELECT 1 FROM _pending_writes WHERE mutation_id > ? AND tbl = ? AND row_key = ?', m.id, k.tbl, k.rowKey);
      if (later) return null;
    }
    return m;
  }

  async function run<O>(name: string, input: unknown, o: RunOptions = {}): Promise<RunResult<O>> {
    const def = commandFor(name);
    if (def.runsOn === 'server') throw new Error(`${name} runs on the server only: use engine.online`);
    const parsed = parse(def, input);
    if (o.dryRun) {
      // The handler sees the mirror and stages its writes; nothing is applied, so there is nothing to roll back.
      const tx = new LocalTx(store, now().toISOString(), deps.uuid(), actor);
      const out = await locked(() => def.run(parsed as never, tx));
      return { output: (await tx.resolveVersions(out)) as O, notices: noticesOf(out, tx), changeId: null };
    }
    const tables = new Set<string>();
    const result = await transaction(() => applyCommand<O>(def, parsed, input, o, tables)).catch(commitFailure);
    if (result.changeId) {
      notify([...tables, '_pending', '_changes']);
      kick();
    }
    return result;
  }

  async function query<O>(name: string, input: unknown): Promise<{ output: O; tables: string[] }> {
    const def = commandFor(name);
    if (!def.annotations.readOnlyHint) throw new Error(`${name} writes: use engine.run`);
    if (def.runsOn === 'server') throw new Error(`${name} runs on the server only: use engine.online`);
    const parsed = parse(def, input);
    const tx = new ReadingTx(store, now().toISOString(), deps.uuid(), actor);
    const output = (await locked(() => def.run(parsed as never, tx))) as O;
    return { output, tables: [...tx.tables] };
  }

  async function runAll(commands: readonly GroupCommand[], o: { groupId?: string } = {}): Promise<RunResult[]> {
    const parsed = commands.map((c) => {
      const def = commandFor(c.name);
      if (def.runsOn === 'server') throw new Error(`${c.name} runs on the server only: use engine.online`);
      return { def, parsed: parse(def, c.input), input: c.input, changeId: c.changeId };
    });
    const tables = new Set<string>();
    const results = await transaction(async () => {
      const out: RunResult[] = [];
      for (const c of parsed) out.push(await applyCommand(c.def, c.parsed, c.input, { groupId: o.groupId, changeId: c.changeId }, tables));
      return out;
    }).catch(commitFailure);
    if (results.some((r) => r.changeId)) {
      notify([...tables, '_pending', '_changes']);
      kick();
    }
    return results;
  }

  /** A deferred foreign key fails at COMMIT, outside the handler: in the handlers' words. */
  const commitFailure = (e: unknown): never => {
    const f = e instanceof CommandError ? null : sqliteFailure(e);
    throw f ? new CommandError(f.code, f.message) : e;
  };

  /** Runs one command's handler on the mirror and records it (inside the caller's transaction); the tables it wrote are added to `tables`. */
  async function applyCommand<O>(def: CommandDef, parsed: unknown, input: unknown, o: RunOptions, tables: Set<string>): Promise<RunResult<O>> {
    const changeId = o.changeId ?? deps.uuid();
    const issuedAt = now().toISOString();
    const tx = new LocalTx(store, issuedAt, changeId, actor);
    const out = await def.run(parsed as never, tx);
    if (!tx.staged.length) return { output: (await tx.resolveVersions(out)) as O, notices: noticesOf(out, tx), changeId: null };
    if (def.annotations.readOnlyHint) throw new Error(`${def.name} is read-only but staged writes`);
    const key = def.coalesceKey?.(parsed as never) ?? null;
    const groupId = o.groupId ?? null;
    const staged = tx.staged.map((s) => ({ tbl: s.table, rowKey: keyText(s.table, s.op === 'insert' ? s.row : s.key) }));
    const target = key && tx.staged.every((s) => s.op === 'update') ? coalesceTarget(key, groupId, staged) : null;
    let id: string;
    try {
      if (target) {
        const w = new LocalWriter(sql, { mutationId: target.id, changeId: target.change_id, merge: true }, issuedAt);
        w.apply(tx);
        // Every staged write matched what the mirror already shows: the mutation it would join already makes this state.
        if (!w.writes.length) return { output: (await tx.resolveVersions(out)) as O, notices: noticesOf(out, tx), changeId: null };
        for (const t of w.tables) tables.add(t);
        sql.runSync('UPDATE _pending SET input = ?, issued_at = ? WHERE id = ?', json(input ?? {}), issuedAt, target.id);
        sql.runSync('UPDATE _changes SET input = ?, issued_at = ? WHERE change_id = ?', json(input ?? {}), issuedAt, target.change_id);
        id = target.change_id;
      } else {
        const mutationId = Number(readMeta(sql, 'mutation_id') ?? 0) + 1;
        const w = new LocalWriter(sql, { mutationId, changeId, merge: false }, issuedAt);
        w.apply(tx);
        // Nothing the mirror shows changed (an update to the values it already has): nothing to send. An undo is kept, so its mark is the server's too.
        if (!w.writes.length && !tx.undone.length) return { output: (await tx.resolveVersions(out)) as O, notices: noticesOf(out, tx), changeId: null };
        writeMeta(sql, 'mutation_id', String(mutationId));
        for (const t of w.tables) tables.add(t);
        sql.runSync(
          'INSERT INTO _pending (id, change_id, command, input, issued_at, group_id, coalesce_key, base_seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          mutationId,
          changeId,
          def.name,
          json(input ?? {}),
          issuedAt,
          groupId,
          key,
          cursor(),
        );
        sql.runSync(
          'INSERT INTO _changes (change_id, mutation_id, command, input, issued_at, group_id, undoes_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
          changeId,
          mutationId,
          def.name,
          json(input ?? {}),
          issuedAt,
          groupId,
          tx.undone[0] ?? null,
        );
        id = changeId;
      }
      if (tx.undone.length) {
        const marks = tx.undone.map(() => '?').join(', ');
        sql.runSync(`UPDATE _changes SET undone_by_id = ?, undone_at = ? WHERE change_id IN (${marks})`, id, issuedAt, ...tx.undone);
      }
    } catch (e) {
      const f = sqliteFailure(e);
      throw f ? new CommandError(f.code, f.message) : e;
    }
    return { output: (await tx.resolveVersions(out)) as O, notices: noticesOf(out, tx), changeId: id };
  }

  async function queue(name: string, input: unknown): Promise<string> {
    const def = commandFor(name);
    if (def.runsOn === 'server') throw new Error(`${name} runs on the server only: use engine.online`);
    parse(def, input);
    const changeId = deps.uuid();
    await transaction(() => {
      sql.runSync(
        'INSERT INTO _pending (id, change_id, command, input, issued_at, group_id, coalesce_key, base_seq) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)',
        nextMutationId(),
        changeId,
        def.name,
        json(input ?? {}),
        now().toISOString(),
        cursor(),
      );
    });
    notify(['_pending']);
    kick();
    return changeId;
  }

  /** A sync for a caller waiting on the server (engine.online): once the server calls have ended, none is left to wait for. */
  async function reach(): Promise<void> {
    if (serverCallsEnded) throw new EngineStoppedError();
    await sync();
    if (serverCallsEnded) throw new EngineStoppedError();
  }

  async function online(name: string, input: unknown): Promise<OnlineResult> {
    const def = commandFor(name);
    if (def.runsOn !== 'server') throw new Error(`${name} runs on the phone: use engine.run`);
    if (def.annotations.readOnlyHint) throw new Error(`${name} only reads: call it through the API client's command`);
    parse(def, input);
    // Reach the server first: out of reach, nothing is numbered, so nothing is left to go later.
    await reach();
    if (lastFailure) throw lastFailure;
    const changeId = deps.uuid();
    let answer: MutationAnswer | null = null;
    const hear = (id: string, a: MutationAnswer) => {
      if (id === changeId) answer = a;
    };
    answerFns.add(hear);
    awaited.add(changeId);
    let acked: boolean;
    try {
      await transaction(() => {
        sql.runSync(
          'INSERT INTO _pending (id, change_id, command, input, issued_at, group_id, coalesce_key, base_seq) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)',
          nextMutationId(),
          changeId,
          def.name,
          json(input ?? {}),
          now().toISOString(),
          cursor(),
        );
      });
      notify(['_pending']);
      await reach();
      acked = await locked(() => {
        const row = sql.getFirstSync<{ result: string | null }>('SELECT result FROM _pending WHERE change_id = ?', changeId);
        if (row?.result) answer ??= JSON.parse(row.result) as MutationAnswer;
        // No answer reached the caller: it goes with the next sync, and a refusal is listed like any other.
        if (row && !answer) awaited.delete(changeId);
        return !row;
      });
    } catch (e) {
      if (!answer) awaited.delete(changeId);
      throw e;
    } finally {
      answerFns.delete(hear);
    }
    const a = answer as MutationAnswer | null;
    if (a?.status === 'rejected') throw new CommandError(a.error.error, a.error.message, a.error.detail);
    if (a && acked) return { changeId, seq: a.seq, notices: a.notices };
    if (a) {
      // Committed, but the pull that brings its rows failed: one more sync, then it is saved but not shown.
      await reach();
      if (await locked(() => !sql.getFirstSync('SELECT 1 FROM _pending WHERE change_id = ?', changeId))) return { changeId, seq: a.seq, notices: a.notices };
      throw new SavedNotShownError();
    }
    throw lastFailure ?? new Error(`${name} was sent but its answer has not arrived yet`);
  }

  // ── push (§5.2) ──────────────────────────────────────────────────────────────────────────────

  async function register(): Promise<void> {
    if (readMeta(sql, 'registered') === '1') return;
    await transport.register({ clientId: me, deviceId: deps.device.id, platform: deps.device.platform, name: deps.device.name, appVersion: deps.device.appVersion, protocol: SYNC_PROTOCOL });
    await locked(() => writeMeta(sql, 'registered', '1'));
  }

  interface PendingRow {
    id: number;
    change_id: string;
    command: string;
    input: string;
    issued_at: string;
    group_id: string | null;
    base_seq: number;
  }

  async function push(): Promise<void> {
    await register();
    for (;;) {
      // Read and marked sent under the lock: a command coalescing into a queued mutation either lands before the read (and is sent) or finds it sent (and makes its own).
      const batch = await locked(() => {
        const rows = sql.getAllSync<PendingRow>('SELECT id, change_id, command, input, issued_at, group_id, base_seq FROM _pending WHERE result IS NULL ORDER BY id LIMIT ?', SYNC_PUSH_MAX);
        // One request per run of mutations made against the same cursor, so conflict notices compare exactly.
        const cut = rows.findIndex((x) => x.base_seq !== rows[0]!.base_seq);
        const out = cut < 0 ? rows : rows.slice(0, cut);
        if (out.length) sql.runSync(`UPDATE _pending SET state = 'sent' WHERE state = 'queued' AND id IN (${out.map(() => '?').join(', ')})`, ...out.map((r) => r.id));
        return out;
      });
      if (!batch.length) return;
      let res: SyncPushResponse;
      try {
        res = await transport.push({
          clientId: me,
          protocol: SYNC_PROTOCOL,
          baseSeq: batch[0]!.base_seq,
          mutations: batch.map((r) => ({
            id: r.id,
            changeId: r.change_id,
            command: r.command,
            input: JSON.parse(r.input) as unknown,
            issuedAt: r.issued_at,
            ...(r.group_id ? { groupId: r.group_id } : {}),
          })),
        });
      } catch (e) {
        const f = failure(e);
        if (f?.status === 409 && f.code === 'unregistered') await locked(() => writeMeta(sql, 'registered', null));
        throw e;
      }
      const answers: [string, MutationAnswer][] = [];
      await locked(() => {
        for (const r of res.results) {
          const m = batch.find((b) => b.id === r.id);
          if (!m) continue;
          if (r.status === 'rejected' && !r.error) throw new Error(`The server refused mutation ${r.id} without saying why`);
          const answer: MutationAnswer = r.error
            ? { status: 'rejected', seq: r.seq ?? null, notices: r.notices, error: r.error }
            : { status: 'committed', seq: r.seq ?? null, notices: r.notices };
          sql.runSync('UPDATE _pending SET result = ? WHERE id = ?', json(answer), r.id);
          answers.push([m.change_id, answer]);
        }
      });
      for (const [id, a] of answers) answerFns.forEach((f) => safely(() => f(id, a)));
      notify(['_pending']);
    }
  }

  // ── pull (§5.3, §5.5) ────────────────────────────────────────────────────────────────────────

  async function refreshCatalog(domain: CatalogDomain): Promise<void> {
    const release = await transport.catalog(domain, catalogRev(sql, domain));
    const tables = await transaction(() => applyRelease(sql, release)).catch((e: unknown) => {
      forgetCatalogRevs(sql);
      throw e;
    });
    if (tables.length) notify(tables);
  }

  const shadowOf = (tbl: string, rowKey: string) => sql.getFirstSync<{ row: string | null }>('SELECT row FROM _shadow WHERE tbl = ? AND row_key = ?', tbl, rowKey);

  /** What a key should show: the server's row with every command still pending laid over it (§5.5). Undefined: no shadow. */
  function overlay(tbl: string, rowKey: string): { row: Rec | null; writes: number } | undefined {
    const sh = shadowOf(tbl, rowKey);
    if (!sh) return undefined;
    let row = sh.row == null ? null : (JSON.parse(sh.row) as Rec);
    const writes = sql.getAllSync<{ op: 'i' | 'u' | 'd'; cols: string | null }>('SELECT op, cols FROM _pending_writes WHERE tbl = ? AND row_key = ? ORDER BY mutation_id, ord', tbl, rowKey);
    for (const w of writes) {
      const cols = w.cols == null ? {} : (JSON.parse(w.cols) as Rec);
      if (w.op === 'i') row = { ...(row ?? {}), ...cols };
      else if (w.op === 'u') row = row == null ? null : { ...row, ...cols };
      else row = null;
    }
    return { row, writes: writes.length };
  }

  /** Writes a key's display row into the mirror; a key no command waits on any more leaves `_shadow`. */
  function rebuild(tbl: string, rowKey: string): void {
    const o = overlay(tbl, rowKey);
    if (!o) return;
    if (o.row) upsertStored(sql, tbl, completeRow(tbl, o.row));
    else deleteStored(sql, tbl, keyFromText(tbl, rowKey));
    if (!o.writes) sql.runSync('DELETE FROM _shadow WHERE tbl = ? AND row_key = ?', tbl, rowKey);
  }

  /**
   * "Waiting on sync": a command whose preview the mirror can't show (its parent went, here or on the
   * server, and the row went with it or was parked) is `conflicted`; one whose preview shows again is
   * back to `sent` (never `queued`: what was sent must not be merged into).
   */
  function markWaiting(changed: Iterable<string>): void {
    // Only commands with a write in a changed table, or in one that refers to it (a cascade may have taken its preview), can change state.
    const scope = [...referringClosure(changed)];
    if (!scope.length) return;
    const inScope = `SELECT DISTINCT mutation_id FROM _pending_writes WHERE tbl IN (${scope.map(() => '?').join(', ')})`;
    const keys = sql.getAllSync<{ id: number; tbl: string; row_key: string }>(`SELECT mutation_id AS id, tbl, row_key FROM _pending_writes WHERE mutation_id IN (${inScope})`, ...scope);
    const candidates = new Set(keys.map((k) => k.id));
    const hidden = new Set<number>();
    const seen = new Map<string, boolean>();
    for (const k of keys) {
      const at = `${k.tbl}|${k.row_key}`;
      let gone = seen.get(at);
      if (gone === undefined) {
        const o = overlay(k.tbl, k.row_key);
        seen.set(at, (gone = !!o?.row && !storedRow(sql, k.tbl, keyFromText(k.tbl, k.row_key))));
      }
      if (gone) hidden.add(k.id);
    }
    for (const id of candidates) {
      if (hidden.has(id)) sql.runSync(`UPDATE _pending SET state = 'conflicted' WHERE id = ?`, id);
      else sql.runSync(`UPDATE _pending SET state = 'sent' WHERE id = ? AND state = 'conflicted'`, id);
    }
  }

  /** Tables that may hold rows referring to a row of these tables, these included (the FK graph's closure). */
  function referringClosure(tables: Iterable<string>): Set<string> {
    const out = new Set<string>();
    const walk = (t: string) => {
      if (out.has(t)) return;
      out.add(t);
      for (const fk of referrersOf(t)) walk(fk.table);
    };
    for (const t of tables) walk(t);
    return out;
  }

  /** Moves a row (and what cascades from it) out of the mirror, keeping the server's copy in `_shadow`. */
  function park(tbl: string, row: Rec, parked: Set<string>): void {
    const rowKey = keyText(tbl, row);
    if (parked.has(`${tbl}|${rowKey}`)) return;
    parked.add(`${tbl}|${rowKey}`);
    if (!shadowOf(tbl, rowKey)) {
      const hasWrites = sql.getFirstSync('SELECT 1 FROM _pending_writes WHERE tbl = ? AND row_key = ?', tbl, rowKey);
      // With commands pending, the mirror row is a preview: the server's copy is already in _shadow. Without, the row is the server's.
      if (!hasWrites) sql.runSync('INSERT INTO _shadow (tbl, row_key, row) VALUES (?, ?, ?)', tbl, rowKey, json(row));
    }
    // What SQLite would delete with it goes with it.
    for (const fk of referrersOf(tbl)) if (fk.onDelete === 'cascade') for (const child of referencingRows(sql, fk, row)) park(fk.table, child, parked);
    deleteStored(sql, tbl, row);
  }

  /**
   * Rows the mirror can't hold (their parent is gone, here or on the server) leave it until it can
   * (markWaiting then marks their commands). Only tables whose rows changed, or that refer to one
   * that did, are checked.
   */
  function settleForeignKeys(changed: Iterable<string>): Set<string> {
    const tables = new Set<string>();
    const parked = new Set<string>();
    let check = referringClosure(changed);
    for (;;) {
      const bad = [...check].flatMap((t) => sql.getAllSync<{ table: string; rowid: number }>(`PRAGMA main.foreign_key_check("${t}")`));
      if (!bad.length) return tables;
      const parkedNow = new Set<string>();
      for (const v of bad) {
        const row = sql.getFirstSync<Rec>(`SELECT * FROM "${v.table}" WHERE rowid = ?`, v.rowid);
        if (!row) continue;
        park(v.table, row, parked);
        tables.add(v.table);
        parkedNow.add(v.table);
      }
      check = referringClosure(parkedNow);
    }
  }

  async function applyPage(page: Extract<SyncPullResponse, { rows: unknown }>): Promise<{ tables: Set<string>; applied: AppliedRow[]; acked: boolean; refused: RejectedChange[] }> {
    return transaction(() => {
      const tables = new Set<string>();
      const touched = new Map<string, Set<string>>();
      const touch = (t: string, k: string) => (touched.get(t) ?? touched.set(t, new Set()).get(t)!).add(k);
      const applied: AppliedRow[] = [];
      const refused: RejectedChange[] = [];
      const deletes = page.rows.filter((r) => r.op === 'delete').sort((a, b) => rankOf(b.tbl) - rankOf(a.tbl));
      const upserts = page.rows.filter((r) => r.op === 'upsert').sort((a, b) => rankOf(a.tbl) - rankOf(b.tbl));
      for (const r of [...deletes, ...upserts]) {
        if (!RANK.has(r.tbl)) continue;
        const rowKey = keyText(r.tbl, r.key);
        const key = keyFromText(r.tbl, rowKey);
        const before = storedRow(sql, r.tbl, key);
        const own = r.by.kind === 'app' && r.by.clientId === me;
        if (shadowOf(r.tbl, rowKey)) {
          sql.runSync('UPDATE _shadow SET row = ? WHERE tbl = ? AND row_key = ?', r.op === 'delete' ? null : json(toStored(r.tbl, r.row!)), r.tbl, rowKey);
          touch(r.tbl, rowKey);
        } else if (r.op === 'delete') deleteStored(sql, r.tbl, key);
        else upsertStored(sql, r.tbl, completeRow(r.tbl, r.row!));
        tables.add(r.tbl);
        if (isRoot(r.tbl) && r.op === 'delete') sql.runSync('DELETE FROM _authors WHERE tbl = ? AND row_key = ?', r.tbl, rowKey);
        else if (isRoot(r.tbl) && !own) {
          const version = r.row!.version;
          if (typeof version !== 'number') throw new Error(`The server sent a ${r.tbl} row without its version`);
          sql.runSync(
            'INSERT INTO _authors (tbl, row_key, version, by_kind, by_name) VALUES (?, ?, ?, ?, ?) ON CONFLICT (tbl, row_key) DO UPDATE SET version = excluded.version, by_kind = excluded.by_kind, by_name = excluded.by_name',
            r.tbl,
            rowKey,
            version,
            r.by.kind,
            r.by.name,
          );
        }
        applied.push({ tbl: r.tbl, key, op: r.op, cols: r.cols ?? null, by: r.by, seq: r.seq, own, before: before && fromStored(r.tbl, before), after: r.op === 'delete' ? null : r.row! });
      }
      let acked = false;
      if (page.lastMutationId != null) {
        const done = sql.getAllSync<{ id: number; change_id: string; command: string; input: string; issued_at: string; result: string }>(
          'SELECT id, change_id, command, input, issued_at, result FROM _pending WHERE id <= ? AND result IS NOT NULL ORDER BY id',
          page.lastMutationId,
        );
        for (const m of done) {
          for (const w of sql.getAllSync<{ tbl: string; row_key: string }>('SELECT DISTINCT tbl, row_key FROM _pending_writes WHERE mutation_id = ?', m.id)) touch(w.tbl, w.row_key);
          sql.runSync('DELETE FROM _pending_writes WHERE mutation_id = ?', m.id);
          sql.runSync('DELETE FROM _pending WHERE id = ?', m.id);
          const answer = JSON.parse(m.result) as MutationAnswer;
          const shown = awaited.delete(m.change_id);
          if (answer.status === 'rejected') {
            const own = sql.getFirstSync<{ undoes_id: string | null; undone_by_id: string | null }>('SELECT undoes_id, undone_by_id FROM _changes WHERE change_id = ?', m.change_id);
            // What a refused undo was to take back and the server does hold (a refused change has left `_changes`).
            const kept = own?.undoes_id ? sql.getAllSync<{ change_id: string }>('SELECT change_id FROM _changes WHERE undone_by_id = ? ORDER BY mutation_id DESC', m.change_id) : [];
            // An undo of what the server never made: both sides already agree.
            const moot = own?.undoes_id != null && !kept.length && answer.error.error === 'not_found';
            // An undo of a save whose named part was refused is listed naming a part the server has, so Try again can work.
            const input = own?.undoes_id && kept.length && !kept.some((k) => k.change_id === own.undoes_id) ? json({ changeId: kept[0]!.change_id }) : m.input;
            // A server-only command whose caller had its answer showed the refusal there.
            if (!shown && !moot) {
              if (!own?.undone_by_id) refused.push({ changeId: m.change_id, command: m.command, input: JSON.parse(input) as unknown, error: answer.error, at: m.issued_at });
              sql.runSync(
                'INSERT INTO _rejected (change_id, command, input, error, at, undone_by_id) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (change_id) DO NOTHING',
                m.change_id,
                m.command,
                input,
                json(answer.error),
                m.issued_at,
                // Taken back here already: held until that undo's own answer.
                own?.undone_by_id ?? null,
              );
            }
            if (moot) sql.runSync('DELETE FROM _rejected WHERE undone_by_id = ?', m.change_id);
            else sql.runSync('UPDATE _rejected SET undone_by_id = NULL WHERE undone_by_id = ?', m.change_id);
            sql.runSync('DELETE FROM _undo WHERE change_id = ?', m.change_id);
            sql.runSync('DELETE FROM _changes WHERE change_id = ?', m.change_id);
            // A refused undo undid nothing: what it named can be undone again.
            sql.runSync('UPDATE _changes SET undone_by_id = NULL, undone_at = NULL WHERE undone_by_id = ?', m.change_id);
          } else sql.runSync('DELETE FROM _rejected WHERE undone_by_id = ?', m.change_id);
          acked = true;
        }
        if (acked) {
          const old = new Date(now().getTime() - UNDO_KEEP_MS).toISOString();
          sql.runSync('DELETE FROM _undo WHERE change_id IN (SELECT change_id FROM _changes WHERE issued_at < ?)', old);
          // A change whose undo still waits stays, so that undo's answer is read against it.
          sql.runSync('DELETE FROM _changes WHERE issued_at < ? AND NOT EXISTS (SELECT 1 FROM _pending p WHERE p.change_id = _changes.undone_by_id)', old);
        }
      }
      // Parked rows (no command of their own) and previews that were waiting come back when they can.
      for (const s of sql.getAllSync<{ tbl: string; row_key: string }>('SELECT tbl, row_key FROM _shadow s WHERE NOT EXISTS (SELECT 1 FROM _pending_writes w WHERE w.tbl = s.tbl AND w.row_key = s.row_key)'))
        touch(s.tbl, s.row_key);
      for (const w of sql.getAllSync<{ tbl: string; row_key: string }>(`SELECT DISTINCT w.tbl, w.row_key FROM _pending_writes w JOIN _pending p ON p.id = w.mutation_id WHERE p.state = 'conflicted'`))
        touch(w.tbl, w.row_key);
      for (const t of [...touched.keys()].sort((a, b) => rankOf(a) - rankOf(b))) {
        for (const k of touched.get(t)!) rebuild(t, k);
        tables.add(t);
      }
      for (const t of settleForeignKeys(tables)) tables.add(t);
      markWaiting(tables);
      writeMeta(sql, 'cursor', String(page.cursor));
      return { tables, applied, acked, refused };
    });
  }

  async function pull(quiet = false): Promise<void> {
    if (readMeta(sql, 'cursor') == null || readMeta(sql, 'resync') || readMeta(sql, 'carried')) {
      await snapshot();
      quiet = true;
    }
    let resets = 0;
    for (;;) {
      const page = await transport.pull({ clientId: me, cursor: cursor() });
      if ('reset' in page) {
        // A snapshot is taken at the server's head, so its cursor is never below the horizon: a second reset is the server's fault.
        if (resets++) throw new Error('The server asked for a snapshot again right after one');
        await snapshot();
        quiet = true;
        continue;
      }
      for (const d of CATALOG_DOMAINS) if ((page.catalog[d as keyof typeof page.catalog] ?? 0) > catalogRev(sql, d)) await refreshCatalog(d);
      const { tables, applied, acked, refused } = await applyPage(page);
      notify([...tables, ...(acked ? ['_pending', '_rejected', '_changes'] : [])]);
      if (refused.length) refusedFns.forEach((f) => safely(() => f(refused)));
      if (applied.length) appliedFns.forEach((f) => safely(() => f(applied, { quiet })));
      if (!page.more) return;
    }
  }

  // ── snapshot (§5.4) ──────────────────────────────────────────────────────────────────────────

  /**
   * The snapshot downloads into staging tables while the mirror keeps showing (and commands keep
   * writing) what it holds; one transaction then swaps the staged rows in, lays every command still
   * waiting over the server's rows (read from staging, never from the mirror a command just wrote),
   * parks what can't stand and moves the cursor to the snapshot's. An interrupted snapshot leaves the
   * mirror and its cursor as they were: the next sync starts it again.
   */
  async function snapshot(): Promise<void> {
    snapshotting = true;
    notify(['_status']);
    try {
      // The snapshot's rows may name catalogue items newer than this device's: the catalogue comes first.
      for (const d of CATALOG_DOMAINS) await refreshCatalog(d);
      await locked(() => createSnapshotStaging(sql));
      let at: number | null = null;
      let from: SyncSnapshotPlace | null = null;
      do {
        const page: SyncSnapshotResponse = await transport.snapshot({ from, s: at });
        at = page.s;
        await transaction(() => {
          for (const { table, rows } of page.tables) for (const row of rows) insertStaged(table, completeRow(table, row));
        });
        from = page.next;
      } while (from);
      await transaction(() => {
        for (const t of [...MIRROR_TABLES].reverse()) sql.execSync(`DELETE FROM "${t}"`);
        for (const t of MIRROR_TABLES) {
          const cols = storableColumns(t).map((c) => `"${c}"`).join(', ');
          sql.execSync(`INSERT INTO "${t}" (${cols}) SELECT ${cols} FROM "${stagingTable(t)}"`);
        }
        // The snapshot is the server's truth: parked rows and other writers' marks from before it go.
        sql.execSync('DELETE FROM _shadow WHERE NOT EXISTS (SELECT 1 FROM _pending_writes w WHERE w.tbl = _shadow.tbl AND w.row_key = _shadow.row_key)');
        sql.execSync('DELETE FROM _authors');
        const keys = sql.getAllSync<{ tbl: string; row_key: string }>('SELECT DISTINCT tbl, row_key FROM _pending_writes');
        for (const k of keys.sort((a, b) => rankOf(a.tbl) - rankOf(b.tbl))) {
          const server = stagedRow(k.tbl, keyFromText(k.tbl, k.row_key));
          sql.runSync('INSERT INTO _shadow (tbl, row_key, row) VALUES (?, ?, ?) ON CONFLICT (tbl, row_key) DO UPDATE SET row = excluded.row', k.tbl, k.row_key, server ? json(server) : null);
          rebuild(k.tbl, k.row_key);
        }
        settleForeignKeys(MIRROR_TABLES);
        markWaiting(MIRROR_TABLES);
        dropSnapshotStaging(sql);
        writeMeta(sql, 'cursor', String(at));
        writeMeta(sql, 'resync', null);
        writeMeta(sql, 'carried', null);
      });
      notify([...MIRROR_TABLES, '_pending']);
    } finally {
      snapshotting = false;
      notify(['_status']);
    }
  }

  function insertStaged(t: string, row: Rec): void {
    const cols = storableColumns(t);
    sql.runSync(`INSERT OR REPLACE INTO "${stagingTable(t)}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, ...cols.map((c) => row[c] as SqlValue));
  }

  function stagedRow(t: string, key: Rec): Rec | null {
    const cols = keyColumns(t);
    return sql.getFirstSync<Rec>(`SELECT * FROM "${stagingTable(t)}" WHERE ${cols.map((c) => `"${c}" = ?`).join(' AND ')}`, ...cols.map((c) => key[c] as SqlValue));
  }

  // ── scheduling ───────────────────────────────────────────────────────────────────────────────

  let running: Promise<void> | null = null;
  let again = false;
  let timer: unknown = null;

  function sync(): Promise<void> {
    if (serverCallsEnded) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        try {
          if (upgradeRequired) return;
          // A push the server refused as a whole (5xx, a gap) still lets the pull bring others' changes; offline, neither can run.
          let pushFailed: unknown = null;
          try {
            await push();
          } catch (e) {
            const f = failure(e);
            if (!f || f.status === 0 || f.status === 426) throw e;
            // After an update that reshaped rows the unsent changes show, but not as changes of their own (schema.ts update): the server's rows would hide them until they are sent.
            if (readMeta(sql, 'carried')) throw e;
            pushFailed = e;
          }
          await pull();
          if (pushFailed) throw pushFailed;
          lastError = null;
          lastFailure = null;
        } catch (e) {
          // Server calls ended mid-way: the sync ends where it was, nothing to report.
          if (e instanceof EngineStoppedError) return;
          // Ended for the new connection (reconnected): this sync goes on over it, so who waits for it hears how that went.
          if (e instanceof ConnectionLostError) continue;
          lastFailure = e;
          const f = failure(e);
          console.log(`PROBE sync failed ${f ? f.status : 'other'}`);
          if (f?.status === 426) upgradeRequired = true;
          lastError = f ? `${f.status}${f.code ? ` ${f.code}` : ''}${f.message ? `: ${f.message}` : ''}` : e instanceof Error ? e.message : String(e);
          // Offline and 426 are states the screens show; a call that got no answer in time is logged too:
          // the backoff tries the same page again, and a page too slow for every try must leave a trace.
          if (!f || (f.status !== 0 && f.status !== 426) || e instanceof ServerTimeoutError) log('sync failed', e);
          return;
        } finally {
          notify(['_status']);
        }
      } while (again && !serverCallsEnded);
    })().finally(() => {
      running = null;
    });
    return running;
  }

  function reconnected(): Promise<void> {
    console.log(`PROBE reconnected, in flight ${inFlight.size}`);
    for (const end of [...inFlight]) end(new ConnectionLostError());
    return sync();
  }

  function endServerCalls() {
    if (serverCallsEnded) return;
    serverCallsEnded = true;
    if (timer) cancel(timer);
    timer = null;
    for (const end of [...inFlight]) end(new EngineStoppedError());
  }

  function kick() {
    if (serverCallsEnded || timer) return;
    timer = later(() => {
      timer = null;
      void sync();
    }, PUSH_BATCH_MS);
  }

  // ── reads for screens ────────────────────────────────────────────────────────────────────────

  const readRejected = (): RejectedChange[] =>
    sql
      .getAllSync<{ change_id: string; command: string; input: string; error: string; at: string }>('SELECT * FROM _rejected WHERE undone_by_id IS NULL ORDER BY at DESC')
      .map((r) => ({ changeId: r.change_id, command: r.command, input: JSON.parse(r.input) as unknown, error: JSON.parse(r.error) as CommandErrorBody, at: r.at }));

  return {
    owner,
    clientId: me,
    sql,
    run,
    query,
    runAll,
    queue,
    undo: (changeId) => run('undo_change', { changeId }),
    online,
    savedNotShown: (name) =>
      sql
        .getAllSync<{ input: string; result: string }>('SELECT input, result FROM _pending WHERE command = ? AND result IS NOT NULL ORDER BY id', commandFor(name).name)
        .filter((r) => (JSON.parse(r.result) as MutationAnswer).status === 'committed')
        .map((r) => JSON.parse(r.input) as unknown),
    read: (table, where = {}, order = [], limit) => store.read(table, { owner_id: owner, ...where }, order, limit),
    aggregate: (a, key, o = {}) => store.aggregate(a, key, o.owner),
    aggregates: (a, where = {}, order = [], o = {}) => store.aggregateList(a, where, order, o.limit, o.owner),
    catalogRev: (domain) => catalogRev(sql, domain),
    finishedRev: () => finishedRev,
    settled: () => locked(() => undefined),
    uuid: () => deps.uuid(),
    now: () => now(),
    subscribe(tables, fn) {
      for (const t of tables) (listeners.get(t) ?? listeners.set(t, new Set()).get(t)!).add(fn);
      return () => tables.forEach((t) => listeners.get(t)?.delete(fn));
    },
    version: (tables) => tables.map((t) => versions.get(t) ?? 0).join('.'),
    sync,
    kick,
    signal(p) {
      if (p.clientId === me || p.seq <= cursor()) return;
      void sync();
    },
    status() {
      const c = sql.getFirstSync<{ n: number; k: number }>(`SELECT count(*) AS n, coalesce(sum(state = 'conflicted'), 0) AS k FROM _pending`)!;
      const r = sql.getFirstSync<{ n: number }>('SELECT count(*) AS n FROM _rejected WHERE undone_by_id IS NULL')!;
      return { pending: c.n, conflicted: c.k, rejected: r.n, upgradeRequired, lastError, timedOut: lastFailure instanceof ServerTimeoutError, fault: faultOf(lastFailure), snapshotting };
    },
    rejected: readRejected,
    async retry(changeId) {
      const r = readRejected().find((x) => x.changeId === changeId);
      if (!r) throw new CommandError('not_found', 'That change is no longer in the list');
      // Undoing an agent's change was queued unpreviewed (the phone's log doesn't hold it): so is its retry. A server-only command is sent again and awaited.
      const unpreviewed = r.command === 'undo_change' && !store.changeSet(String((r.input as { changeId?: unknown }).changeId), me);
      const out: RunResult =
        commandFor(r.command).runsOn === 'server'
          ? await online(r.command, r.input).then((o) => ({ output: null, notices: o.notices, changeId: o.changeId }))
          : unpreviewed
            ? { output: null, notices: [], changeId: await queue(r.command, r.input) }
            : await run(r.command, r.input);
      await locked(() => sql.runSync('DELETE FROM _rejected WHERE change_id = ?', changeId));
      notify(['_rejected']);
      return out;
    },
    discard(changeId) {
      void locked(() => sql.runSync('DELETE FROM _rejected WHERE change_id = ?', changeId)).then(() => notify(['_rejected']));
    },
    conflicted: () => sql.getAllSync<{ changeId: string; command: string }>(`SELECT change_id AS changeId, command FROM _pending WHERE state = 'conflicted' ORDER BY id`),
    changedHereSince(tbl, key, since) {
      return !!sql.getFirstSync(
        'SELECT 1 FROM _undo u JOIN _changes c ON c.change_id = u.change_id WHERE u.tbl = ? AND u.row_key = ? AND c.issued_at > ? AND c.undone_by_id IS NULL LIMIT 1',
        tbl,
        keyText(tbl, { owner_id: owner, ...key }),
        canonicalInstant(since),
      );
    },
    foreignVersion(root, key) {
      const r = sql.getFirstSync<{ version: number; by_kind: Author['kind']; by_name: string }>('SELECT version, by_kind, by_name FROM _authors WHERE tbl = ? AND row_key = ?', root, keyText(root, { owner_id: owner, ...key }));
      return r ? { version: r.version, by: { kind: r.by_kind, name: r.by_name } } : null;
    },
    onApplied(fn) {
      appliedFns.add(fn);
      return () => appliedFns.delete(fn);
    },
    onRefused(fn) {
      refusedFns.add(fn);
      return () => refusedFns.delete(fn);
    },
    onAnswer(fn) {
      answerFns.add(fn);
      return () => answerFns.delete(fn);
    },
    drafts: {
      get: <T>(kind: string, id: string) => {
        const r = sql.getFirstSync<{ value: string }>('SELECT value FROM drafts WHERE kind = ? AND id = ?', kind, id);
        return r ? (JSON.parse(r.value) as T) : null;
      },
      put(kind, id, value) {
        sql.runSync('INSERT INTO drafts (kind, id, value) VALUES (?, ?, ?) ON CONFLICT (kind, id) DO UPDATE SET value = excluded.value', kind, id, json(value));
        notify([draftsTable(kind)]);
      },
      remove(kind, id) {
        sql.runSync('DELETE FROM drafts WHERE kind = ? AND id = ?', kind, id);
        notify([draftsTable(kind)]);
      },
    },
    reconnected,
    endServerCalls,
    async stop() {
      endServerCalls();
      stopping = true;
      try {
        await running;
        await chain;
      } finally {
        closed = true;
      }
    },
  };
}

/** The connection as the engine uses it: once `closed()`, every call throws EngineStoppedError instead of reaching a file that is closing. */
function closedAfterStop(sql: SqlDb, closed: () => boolean): SqlDb {
  const check = () => {
    if (closed()) throw new EngineStoppedError();
  };
  return {
    execSync: (source) => (check(), sql.execSync(source)),
    runSync: (source, ...params) => (check(), sql.runSync(source, ...params)),
    getFirstSync: <T,>(source: string, ...params: SqlValue[]) => (check(), sql.getFirstSync<T>(source, ...params)),
    getAllSync: <T,>(source: string, ...params: SqlValue[]) => (check(), sql.getAllSync<T>(source, ...params)),
  };
}
