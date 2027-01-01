/**
 * The `Tx` every command handler runs against (build spec §7.2), implemented by `PgTx` on the server
 * (apps/api), `LocalTx` on the phone and `MemTx` in the shared tests. Reads go to the store; writes
 * are staged, checked by the generated row codecs, and applied at the end in registry rank order
 * (deletes children first, then inserts and updates parents first) by each side's writer.
 *
 * `BaseTx` holds everything that doesn't depend on the store: ids, staging, aggregates and their
 * diffs, versions, notices and effects. A store supplies `read` and the change-log reads.
 */
import { CommandError, type AgentScope, type Notice } from '../commands/define.ts';
import { AGGREGATES, diffRows, registered, type AggregateName, type DomainOf, type RowOp, type RowSet } from './aggregates.ts';
import { commandUuid, derivedUuid } from './ids.ts';
import type { ActorKind } from './registry.ts';
import { WRITE, type Row, type RowTable, type WriteRow } from './rows.gen.ts';
import { SCHEMA } from './schema.gen.ts';
import { SQL_IN_CHUNK, type Order, type Rec, type Where } from './sql.ts';
import { compareInstants } from './time.ts';

export interface TxActor {
  kind: ActorKind;
  /** Sync client id, OAuth client id or job name. */
  id: string;
  /** "Claude", "Swole app": shown as "Claude edited". */
  name: string;
  scopes: readonly AgentScope[];
}

/** A server effect a command asks for, run after commit by the jobs worker (private.jobs). */
export interface Effect {
  kind: 'notify' | 'push' | 'delete_storage' | 'friend_record' | 'catalog_report';
  payload: Record<string, unknown>;
}

/** One row a change wrote, as the change log holds it. */
export interface ChangeRowView {
  seq: number;
  ord: number;
  tbl: string;
  rowKey: Rec;
  op: 'i' | 'u' | 'd';
  cols: string[] | null;
  systemOnly: boolean;
  before: Rec | null;
  after: Rec | null;
}

/** One command run as the audit log holds it. */
export interface ChangeSetView {
  id: string;
  command: string;
  actorKind: ActorKind;
  actorId: string;
  actorName: string;
  input: unknown;
  issuedAt: string;
  committedAt: string;
  seq: number | null;
  groupId: string | null;
  undoesId: string | null;
  undoneById: string | null;
  undoneAt: string | null;
}

export interface ChangeSetQuery {
  limit: number;
  /** Strictly older than this change (time, then id). */
  before?: { at: string; id: string } | null;
  actorKind?: ActorKind;
  actorId?: string | null;
  /** The change sets of one app action (an editor save). */
  groupId?: string;
}

/** A change set is strictly older than a page's `before`: an earlier instant, or the same one and a lower id (the server's row comparison). */
export function olderThan(s: Pick<ChangeSetView, 'committedAt' | 'id'>, before: ChangeSetQuery['before']): boolean {
  if (!before) return true;
  const d = compareInstants(s.committedAt, before.at);
  return d < 0 || (d === 0 && s.id < before.id);
}

/** Marks where a handler's output names a version it just wrote; `resolveVersions` puts the stored one there. */
const VERSION_MARK = '\u0000version:';

type Patch<T extends RowTable> = Partial<Omit<WriteRow<T>, 'owner_id'>>;
type NewRow<T extends RowTable> = Omit<WriteRow<T>, 'owner_id'> & { owner_id?: string };
export type TypedWhere<T extends RowTable> = { [K in keyof Row<T>]?: Where[string] };
export type TypedOrder<T extends RowTable> = readonly (readonly [keyof Row<T> & string, 'asc' | 'desc'])[];

const pk = (t: string) => (SCHEMA as Record<string, { primaryKey: readonly string[] }>)[t]!.primaryKey;
const writable = (t: string) => new Set((SCHEMA as Record<string, { write: readonly string[] }>)[t]!.write);

export abstract class BaseTx {
  /** Staged writes, in the order the handler made them. */
  readonly staged: RowOp[] = [];
  readonly notices: Notice[] = [];
  readonly effects: Effect[] = [];
  /** Change sets this command undoes. */
  readonly undone: string[] = [];
  private n = 0;
  private readonly cache = new Map<string, RowSet>();
  private lastPut: { root: string; key: Rec } | null = null;
  private readonly versionMarks: { root: string; key: Rec }[] = [];

  readonly owner: string;
  /** The command's time: the app's issuedAt, server time for agents. Every domain time it writes. */
  readonly now: string;
  readonly changeId: string;
  readonly actor: TxActor;

  constructor(owner: string, now: string, changeId: string, actor: TxActor) {
    this.owner = owner;
    this.now = now;
    this.changeId = changeId;
    this.actor = actor;
  }

  /** Rows of a table as stored (with every column), filtered, ordered and limited. */
  protected abstract read(table: string, where: Where, order: Order, limit?: number): Promise<Rec[]>;
  abstract changeSet(id: string): Promise<ChangeSetView | null>;
  abstract changeSets(q: ChangeSetQuery): Promise<ChangeSetView[]>;
  abstract changeRows(changeSetId: string): Promise<ChangeRowView[]>;
  /**
   * How many of the owner's change sets an undo of this group would take (committed, not undone, not
   * an undo), counting those the actor may not read: undo compares it with the members it read.
   */
  abstract groupUndoSize(groupId: string): Promise<number>;
  /**
   * Of these rows, one that a change after `seq` wrote, other than the change sets in `except` (the group
   * being undone); null when none was. Root bumps (`systemOnly`) don't count. Undo's precondition; the log
   * answers it only above `logHorizon()`.
   */
  abstract changedSince<R extends Pick<ChangeRowView, 'tbl' | 'rowKey'>>(rows: readonly R[], seq: number, except: readonly string[]): Promise<R | null>;
  /**
   * The change number the log is complete above: retention removed change sets at or below it, so a
   * change older than this may have later edits the log no longer shows (server: `sync.state.min_seq`).
   */
  abstract logHorizon(): Promise<number>;
  /**
   * This command's change number, taken now: the version every aggregate it writes will have, for a
   * row that must name it (a workout saved as a template names the template's new version). The phone
   * has no number yet and answers its cursor; the server's row replaces it at acknowledgement.
   */
  abstract seq(): Promise<number>;

  /**
   * Catalogue food search for agents (find_foods, lifestyle 2.5): ids of catalogue foods matching
   * the words, best first, from the server's full-text and trigram indexes over names and aliases.
   * Only the server answers: the phone searches its food pack (ADR 0051), never this.
   */
  async searchFoods(_query: string, _limit: number): Promise<{ id: string; rank: number }[]> {
    throw new CommandError('internal', 'Food search runs on the server');
  }

  /** A new id: `uuidv5(changeId, n)`, the same on the phone and the server. */
  uuid(): string {
    return commandUuid(this.changeId, ++this.n);
  }
  /** A natural key's id (medals, auto-stack entries, imports). */
  derivedId(...parts: string[]): string {
    return derivedUuid(...parts);
  }

  // ── reads ────────────────────────────────────────────────────────────────────

  async get<T extends RowTable>(t: T, key: TypedWhere<T>): Promise<Row<T> | null> {
    const rows = await this.read(t, { owner_id: this.owner, ...(key as Where) }, [], 1);
    return (rows[0] as Row<T> | undefined) ?? null;
  }

  /** The owner's rows by default; name `owner_id` to read another (the catalogue account). */
  async select<T extends RowTable>(t: T, where: TypedWhere<T> = {}, order: TypedOrder<T> = [], limit?: number): Promise<Row<T>[]> {
    return (await this.read(t, { owner_id: this.owner, ...(where as Where) }, order, limit)) as Row<T>[];
  }

  /** The aggregate's domain object, or null when its root doesn't exist. `owner` reads the catalogue's. */
  async aggregate<A extends AggregateName>(a: A, key: Rec, o: { owner?: string } = {}): Promise<DomainOf<A> | null> {
    return (await this.aggregateEntry(a, key, o))?.value ?? null;
  }

  /** Like `aggregate`, with its stored root row (archive state, version). */
  async aggregateEntry<A extends AggregateName>(a: A, key: Rec, o: { owner?: string } = {}): Promise<{ value: DomainOf<A>; root: Rec } | null> {
    const rows = await this.aggregateRows(a, key, o.owner ?? this.owner);
    return rows ? { value: AGGREGATES[a].fromRows(rows) as DomainOf<A>, root: rows[AGGREGATES[a].root]![0]! } : null;
  }

  /** Many aggregates at once (one query per table): roots matching `where`, in `order`. */
  async aggregates<A extends AggregateName>(a: A, where: Where = {}, order: Order = [], o: { owner?: string; limit?: number } = {}): Promise<DomainOf<A>[]> {
    return (await this.aggregateList(a, where, order, o)).map((x) => x.value);
  }

  /** Like `aggregates`, with each one's stored root row (archive state, version). */
  async aggregateList<A extends AggregateName>(a: A, where: Where = {}, order: Order = [], o: { owner?: string; limit?: number } = {}): Promise<{ value: DomainOf<A>; root: Rec }[]> {
    const def = AGGREGATES[a];
    const owner = o.owner ?? this.owner;
    const roots = await this.read(def.root, { owner_id: owner, ...where }, order, o.limit);
    if (!roots.length) return [];
    const byRoot = new Map<string, RowSet>(roots.map((r) => [this.rootText(def.root, r), { [def.root]: [r] }]));
    for (const child of def.children) {
      const reg = registered(child);
      const rootReg = registered(def.root);
      if (!reg.rootFk) {
        const rows = await this.read(child, { owner_id: owner }, []);
        for (const set of byRoot.values()) set[child] = rows;
        continue;
      }
      const ids = roots.map((r) => r[reg.rootKey!] as string);
      const rows: Rec[] = [];
      for (let i = 0; i < ids.length; i += SQL_IN_CHUNK) rows.push(...(await this.read(child, { owner_id: owner, [reg.rootFk]: { in: ids.slice(i, i + SQL_IN_CHUNK) } }, [])));
      const rootOfKey = new Map(roots.map((x) => [x[reg.rootKey!], this.rootText(rootReg.name, x)]));
      for (const r of rows) {
        const root = rootOfKey.get(r[reg.rootFk!]);
        if (root) (byRoot.get(root)![child] ??= []).push(r);
      }
    }
    return roots.map((r) => {
      const set = byRoot.get(this.rootText(def.root, r))!;
      const value = def.fromRows(set) as DomainOf<A>;
      this.cache.set(this.cacheKey(a, owner, def.keyOf(value as never)), set);
      return { value, root: r };
    });
  }

  private rootText(root: string, r: Rec) {
    return JSON.stringify(pk(root).map((c) => r[c]));
  }
  private cacheKey(a: string, owner: string, key: Rec) {
    return `${a}|${owner}|${JSON.stringify(key)}`;
  }

  private async aggregateRows(a: AggregateName, key: Rec, owner: string): Promise<RowSet | null> {
    const ck = this.cacheKey(a, owner, key);
    const def = AGGREGATES[a];
    const [root] = await this.read(def.root, { owner_id: owner, ...(key as Where) }, [], 1);
    if (!root) return null;
    const set: RowSet = { [def.root]: [root] };
    for (const child of def.children) {
      const reg = registered(child);
      set[child] = await this.read(child, reg.rootFk ? { owner_id: owner, [reg.rootFk]: root[reg.rootKey!] as string } : { owner_id: owner }, []);
    }
    this.cache.set(ck, set);
    return set;
  }

  // ── writes (staged) ──────────────────────────────────────────────────────────

  private check(t: string, row: Rec, whole: boolean) {
    const codec = (WRITE as Record<string, { safeParse(v: unknown): { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }; shape: Record<string, { safeParse(v: unknown): { success: boolean; error?: { issues: { message: string }[] } } }> }>)[t];
    if (!codec) throw new Error(`${t} is not a written table`);
    if (whole) {
      const r = codec.safeParse(row);
      if (!r.success) {
        const i = r.error!.issues[0]!;
        throw new CommandError('invalid', `${t}.${i.path.map(String).join('.')}: ${i.message}`, { table: t, column: String(i.path[0] ?? '') });
      }
      return;
    }
    for (const [c, v] of Object.entries(row)) {
      const col = codec.shape[c];
      if (!col) throw new Error(`${t}.${c} is not a written column`);
      const r = col.safeParse(v);
      if (!r.success) throw new CommandError('invalid', `${t}.${c}: ${r.error!.issues[0]!.message}`, { table: t, column: c });
    }
  }

  insert<T extends RowTable>(t: T, row: NewRow<T>): void {
    const full = { owner_id: this.owner, ...(row as Rec) };
    this.check(t, full, true);
    this.staged.push({ op: 'insert', table: t, row: full });
  }

  /** Insert unless a row with this key exists (the owner's lock makes the check safe). */
  async insertIfAbsent<T extends RowTable>(t: T, row: NewRow<T>): Promise<boolean> {
    const full: Rec = { owner_id: this.owner, ...(row as Rec) };
    const key = Object.fromEntries(pk(t).map((c) => [c, full[c]]));
    const staged = this.staged.some((s) => s.table === t && s.op === 'insert' && pk(t).every((c) => s.row[c] === full[c]));
    if (staged || (await this.read(t, key as Where, [], 1)).length) return false;
    this.insert(t, row);
    return true;
  }

  update<T extends RowTable>(t: T, key: TypedWhere<T>, patch: Patch<T>): void {
    const k = { owner_id: this.owner, ...(key as Rec) };
    const cols = writable(t);
    const p = Object.fromEntries(Object.entries(patch as Rec).filter(([c, v]) => v !== undefined && cols.has(c)));
    if (!Object.keys(p).length) return;
    this.check(t, p, false);
    this.staged.push({ op: 'update', table: t, key: k, patch: p });
  }

  delete<T extends RowTable>(t: T, key: TypedWhere<T>): void {
    this.staged.push({ op: 'delete', table: t, key: { owner_id: this.owner, ...(key as Rec) } });
  }

  /** Writes what changed between two states of an aggregate (`before` null: a new one). */
  async put<A extends AggregateName>(a: A, before: DomainOf<A> | null, after: DomainOf<A>): Promise<void> {
    const def = AGGREGATES[a];
    const key = def.keyOf(after as never);
    let prev: RowSet = {};
    if (before) {
      const ck = this.cacheKey(a, this.owner, def.keyOf(before as never));
      prev = this.cache.get(ck) ?? (await this.aggregateRows(a, def.keyOf(before as never), this.owner)) ?? {};
    }
    const next = def.toRows(this.owner, after as never, prev);
    const oldRoot = prev[def.root]?.[0];
    if (oldRoot) for (const c of def.keep) next[def.root]![0]![c] = oldRoot[c];
    for (const op of diffRows(prev, next)) {
      if (op.op === 'insert') this.check(op.table, op.row, true);
      else if (op.op === 'update') this.check(op.table, op.patch, false);
      this.staged.push(op);
    }
    this.cache.set(this.cacheKey(a, this.owner, key), next);
    this.lastPut = { root: def.root, key };
  }

  /** Agents: refuse with `stale` unless the root's version is the one they read. */
  async expectVersion(root: RowTable, key: Rec, version: string, entity: string): Promise<void> {
    const [row] = await this.read(root, { owner_id: this.owner, ...(key as Where) }, [], 1);
    if (!row) throw new CommandError('not_found', `No ${entity.replace(/_/g, ' ')} ${Object.values(key).join(' ')}`, { entity, path: ['version'] });
    const current = String(row.version);
    if (current !== version)
      throw new CommandError('stale', `The ${entity.replace(/_/g, ' ')} changed since version ${version}. Read it again and retry with the new version.`, {
        entity,
        id: String(Object.values(key)[0] ?? ''),
        version: current,
        path: ['version'],
      });
  }

  /**
   * The version an aggregate has once this command is applied (by default the one `put` last wrote): a
   * mark that `resolveVersions` replaces with the stored root's version after the writes. A put that
   * changed nothing keeps the version it had, so the answer is exact either way.
   */
  newVersion(a?: AggregateName, key?: Rec): string {
    const target = a ? { root: AGGREGATES[a].root, key: key! } : this.lastPut;
    if (!target) throw new Error('newVersion() before any put');
    this.versionMarks.push(target);
    return `${VERSION_MARK}${this.versionMarks.length - 1}`;
  }

  /** Replaces every version mark in a handler's output with the root's stored version (call after the writes). */
  async resolveVersions<T>(output: T): Promise<T> {
    if (!this.versionMarks.length) return output;
    const versions = await Promise.all(
      this.versionMarks.map(async (m) => {
        const [row] = await this.read(m.root, { owner_id: this.owner, ...(m.key as Where) }, [], 1);
        return row ? String(row.version) : '';
      }),
    );
    const fill = (v: unknown): unknown => {
      if (typeof v === 'string' && v.startsWith(VERSION_MARK)) return versions[Number(v.slice(VERSION_MARK.length))];
      if (Array.isArray(v)) return v.map(fill);
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)]));
      return v;
    };
    return fill(output) as T;
  }

  notice(n: Notice): void {
    this.notices.push(n);
  }
  effect(e: Effect): void {
    this.effects.push(e);
  }
  /** This command undoes those change sets (marked undone in the same transaction). */
  undoes(...ids: string[]): void {
    this.undone.push(...ids);
  }
}

/** The staged writes in the order a writer applies them: deletes children first, then values a set no longer holds, then the rest parents first. */
export function writeOrder(ops: readonly RowOp[]): RowOp[] {
  const rank = (t: string) => registered(t).rank;
  const isSetTable = (t: string) => t === 'workout_sets' || t === 'template_sets';
  const deletes = ops.filter((o) => o.op === 'delete').sort((a, b) => rank(b.table) - rank(a.table));
  // A value cleared on a set goes before its instance's metric mask changes (the mask cascades to sets, and a
  // value for a column the mask no longer declares is refused).
  const clears: RowOp[] = [];
  const rest: RowOp[] = [];
  for (const o of ops) {
    if (o.op === 'delete') continue;
    if (o.op === 'update' && isSetTable(o.table)) {
      const nulls = Object.fromEntries(Object.entries(o.patch).filter(([c, v]) => c.startsWith('m_') && v === null));
      const others = Object.fromEntries(Object.entries(o.patch).filter(([c, v]) => !(c.startsWith('m_') && v === null)));
      if (Object.keys(nulls).length) clears.push({ ...o, patch: nulls });
      if (Object.keys(others).length) rest.push({ ...o, patch: others });
      continue;
    }
    rest.push(o);
  }
  const stable = rest.map((o, i) => ({ o, i })).sort((a, b) => rank(a.o.table) - rank(b.o.table) || a.i - b.i).map((x) => x.o);
  // A set type an instance stops offering goes after its sets have moved off it (an exercise swapped for
  // another keeps its sets), unless the instance itself goes.
  // Looked up, not searched for: undoing a large import deletes thousands of both, and the server answers no one else meanwhile.
  const gone = new Set(deletes.flatMap((d) => (d.op === 'delete' && (d.table === 'workout_exercises' || d.table === 'template_exercises') ? [`${d.table} ${String(d.key.id)}`] : [])));
  const late = (o: RowOp) =>
    o.op === 'delete' &&
    ((o.table === 'workout_exercise_set_types' && !gone.has(`workout_exercises ${String(o.key.workout_exercise_id)}`)) ||
      (o.table === 'template_exercise_set_types' && !gone.has(`template_exercises ${String(o.key.template_exercise_id)}`)));
  return [...deletes.filter((o) => !late(o)), ...clears, ...stable, ...deletes.filter(late)];
}

export type Tx = BaseTx;
