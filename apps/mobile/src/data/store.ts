/**
 * Reads of the phone's data (build spec §6.5, §7.2): the mirror (display state: server rows with the
 * unsent commands laid over them) and the attached catalogue. `LocalTx` is the handlers' Tx on the
 * phone: its reads see the mirror, its change log is the phone's own (`_changes`, `_undo`), and its
 * staged writes are applied by `applyStaged` (writer.ts). Every read is synchronous underneath, so a
 * screen reads on its first frame and a handler never yields to other work mid-command.
 */
import {
  AGGREGATES,
  APP_ACTOR_NAME,
  BaseTx,
  CATALOGUE_ACCOUNT,
  buildSelect,
  olderThan,
  compareBy,
  registered,
  SQL_IN_CHUNK,
  type AggregateName,
  type ChangeRowView,
  type ChangeSetQuery,
  type ChangeSetView,
  type DomainOf,
  type Order,
  type Rec,
  type RowSet,
  type TxActor,
  type Where,
} from '@swole/shared';
import { CATALOG_DB_TABLES } from './mirror.gen';
import { fromStored, keyColumns, keyFromText, keyText } from './rows';
import { readMeta } from './schema';
import type { SqlDb, SqlValue } from './sqlite';

const CAT_TABLES = new Set(CATALOG_DB_TABLES);

export class LocalStore {
  readonly sql: SqlDb;
  readonly owner: string;
  constructor(sql: SqlDb, owner: string) {
    this.sql = sql;
    this.owner = owner;
  }

  /** Rows of a table (all columns, generated ones included), filtered, ordered (then by key) and limited. */
  read(table: string, where: Where, order: Order = [], limit?: number): Rec[] {
    const own = where.owner_id;
    const owners = own == null || typeof own !== 'object' ? [own] : 'in' in own ? [...own.in] : null;
    if (owners && owners.length > 1 && owners.includes(CATALOGUE_ACCOUNT) && CAT_TABLES.has(table)) {
      // "The catalogue's or mine": both files, one order.
      const full = this.fullOrder(table, order);
      const rows = owners.flatMap((o) => this.read(table, { ...where, owner_id: o as string }, order, limit));
      rows.sort(compareBy(table, full));
      return limit == null ? rows : rows.slice(0, limit);
    }
    const schema = owners?.length === 1 && owners[0] === CATALOGUE_ACCOUNT && CAT_TABLES.has(table) ? 'cat' : undefined;
    const q = buildSelect('sqlite', table, where, { order: this.fullOrder(table, order), limit, schema });
    return this.sql.getAllSync<Rec>(q.text, ...(q.params as SqlValue[])).map((r) => fromStored(table, r));
  }

  private fullOrder(table: string, order: Order): Order {
    const named = new Set(order.map(([c]) => c));
    return [...order, ...keyColumns(table).filter((c) => !named.has(c)).map((c) => [c, 'asc'] as const)];
  }

  /** One aggregate's rows (root and children), or null when the root doesn't exist. */
  aggregateRows(a: AggregateName, key: Rec, owner = this.owner): RowSet | null {
    const def = AGGREGATES[a];
    const [root] = this.read(def.root, { owner_id: owner, ...(key as Where) }, [], 1);
    if (!root) return null;
    const set: RowSet = { [def.root]: [root] };
    for (const child of def.children) {
      const reg = registered(child);
      set[child] = this.read(child, reg.rootFk ? { owner_id: owner, [reg.rootFk]: root[reg.rootKey!] as string } : { owner_id: owner }, []);
    }
    return set;
  }

  /** An aggregate's domain object and its stored root row (version, archive state), or null. */
  aggregate<A extends AggregateName>(a: A, key: Rec, owner = this.owner): { value: DomainOf<A>; root: Rec } | null {
    const rows = this.aggregateRows(a, key, owner);
    return rows ? { value: AGGREGATES[a].fromRows(rows) as DomainOf<A>, root: rows[AGGREGATES[a].root]![0]! } : null;
  }

  /** Many aggregates at once (one query per table, in chunks): roots matching `where`, in `order`. */
  aggregateList<A extends AggregateName>(a: A, where: Where, order: Order = [], limit?: number, owner = this.owner): { value: DomainOf<A>; root: Rec }[] {
    const def = AGGREGATES[a];
    const roots = this.read(def.root, { owner_id: owner, ...where }, order, limit);
    if (!roots.length) return [];
    const sets = roots.map((r): RowSet => ({ [def.root]: [r] }));
    for (const child of def.children) {
      const reg = registered(child);
      if (!reg.rootFk) {
        const rows = this.read(child, { owner_id: owner });
        for (const set of sets) set[child] = rows;
        continue;
      }
      const at = new Map(roots.map((r, i) => [r[reg.rootKey!], i]));
      const ids = [...at.keys()] as string[];
      for (const set of sets) set[child] = [];
      for (let i = 0; i < ids.length; i += SQL_IN_CHUNK)
        for (const row of this.read(child, { owner_id: owner, [reg.rootFk]: { in: ids.slice(i, i + SQL_IN_CHUNK) } })) sets[at.get(row[reg.rootFk])!]![child]!.push(row);
    }
    return sets.map((set, i) => ({ value: def.fromRows(set) as DomainOf<A>, root: roots[i]! }));
  }

  cursor(): number {
    return Number(readMeta(this.sql, 'cursor') ?? 0);
  }

  // ── the phone's own change log ───────────────────────────────────────────────────────────────

  changeSet(id: string, clientId: string): ChangeSetView | null {
    const r = this.sql.getFirstSync<ChangeRecord>('SELECT * FROM _changes WHERE change_id = ?', id);
    return r ? changeView(r, clientId) : null;
  }

  changeSets(q: ChangeSetQuery, clientId: string): ChangeSetView[] {
    if (q.actorKind && q.actorKind !== 'app') return [];
    if (q.actorId && q.actorId !== clientId) return [];
    const rows = q.groupId
      ? this.sql.getAllSync<ChangeRecord>('SELECT * FROM _changes WHERE group_id = ? ORDER BY mutation_id DESC LIMIT ?', q.groupId, q.limit)
      : this.sql.getAllSync<ChangeRecord>('SELECT * FROM _changes ORDER BY mutation_id DESC LIMIT ?', q.limit);
    return rows.map((r) => changeView(r, clientId)).filter((c) => olderThan(c, q.before));
  }

  /** The phone's log holds only the app's own changes, all of which it reads. */
  groupUndoSize(groupId: string): number {
    return this.sql.getFirstSync<{ n: number }>('SELECT count(*) AS n FROM _changes WHERE group_id = ? AND undone_by_id IS NULL AND undoes_id IS NULL', groupId)!.n;
  }

  changeRows(changeId: string): ChangeRowView[] {
    const c = this.sql.getFirstSync<{ mutation_id: number }>('SELECT mutation_id FROM _changes WHERE change_id = ?', changeId);
    if (!c) return [];
    return this.sql
      .getAllSync<{ ord: number; tbl: string; row_key: string; op: 'i' | 'u' | 'd'; cols: string | null; before: string | null; after: string | null }>(
        'SELECT ord, tbl, row_key, op, cols, before, after FROM _undo WHERE change_id = ? ORDER BY ord',
        changeId,
      )
      .map((r) => ({
        seq: c.mutation_id,
        ord: r.ord,
        tbl: r.tbl,
        rowKey: keyFromText(r.tbl, r.row_key),
        op: r.op,
        cols: r.cols == null ? null : (JSON.parse(r.cols) as string[]),
        systemOnly: false,
        before: r.before == null ? null : fromStored(r.tbl, JSON.parse(r.before) as Rec),
        after: r.after == null ? null : fromStored(r.tbl, JSON.parse(r.after) as Rec),
      }));
  }

  /** Did a later change made on this phone, outside `except`, write the row? (The server checks every writer at push.) */
  rowChangedSince(tbl: string, rowKey: Rec, seq: number, except: readonly string[]): boolean {
    return (
      this.sql.getFirstSync<{ n: number }>(
        `SELECT count(*) AS n FROM _undo u JOIN _changes c ON c.change_id = u.change_id WHERE u.tbl = ? AND u.row_key = ? AND c.mutation_id > ?
           AND c.change_id NOT IN (SELECT value FROM json_each(?))`,
        tbl,
        keyText(tbl, rowKey),
        seq,
        JSON.stringify(except),
      )!.n > 0
    );
  }
}

interface ChangeRecord {
  change_id: string;
  mutation_id: number;
  command: string;
  input: string;
  issued_at: string;
  group_id: string | null;
  undoes_id: string | null;
  undone_by_id: string | null;
  undone_at: string | null;
}

/** A phone change set as the handlers read one. `seq` is the phone's own order (its mutation id). */
const changeView = (r: ChangeRecord, clientId: string): ChangeSetView => ({
  id: r.change_id,
  command: r.command,
  actorKind: 'app',
  actorId: clientId,
  actorName: APP_ACTOR_NAME,
  input: JSON.parse(r.input) as unknown,
  issuedAt: r.issued_at,
  committedAt: r.issued_at,
  seq: r.mutation_id,
  groupId: r.group_id,
  undoesId: r.undoes_id,
  undoneById: r.undone_by_id,
  undoneAt: r.undone_at,
});

/** The handlers' Tx on the phone. */
export class LocalTx extends BaseTx {
  readonly store: LocalStore;
  readonly clientId: string;
  constructor(store: LocalStore, now: string, changeId: string, actor: TxActor) {
    super(store.owner, now, changeId, actor);
    this.store = store;
    this.clientId = actor.id;
  }
  protected async read(table: string, where: Where, order: Order, limit?: number): Promise<Rec[]> {
    return this.store.read(table, where, order, limit);
  }
  async changeSet(id: string) {
    return this.store.changeSet(id, this.clientId);
  }
  async changeSets(q: ChangeSetQuery) {
    return this.store.changeSets(q, this.clientId);
  }
  async changeRows(changeSetId: string) {
    return this.store.changeRows(changeSetId);
  }
  async groupUndoSize(groupId: string) {
    return this.store.groupUndoSize(groupId);
  }
  async changedSince<R extends Pick<ChangeRowView, 'tbl' | 'rowKey'>>(rows: readonly R[], seq: number, except: readonly string[]) {
    return rows.find((r) => this.store.rowChangedSince(r.tbl, r.rowKey, seq, except)) ?? null;
  }
  /**
   * The phone's log holds only its own changes (agents' are undone on the server), and it drops them
   * oldest first at 90 days, so it is never thinned above a change it still holds.
   */
  async logHorizon() {
    return 0;
  }
  /** The phone has no change number yet: its cursor. The server's row replaces it at acknowledgement. */
  async seq() {
    return this.store.cursor();
  }
}

/** A read-only command's Tx: records each table it read, so what it showed can follow them (Engine.query). */
export class ReadingTx extends LocalTx {
  readonly tables = new Set<string>();
  protected override async read(table: string, where: Where, order: Order, limit?: number): Promise<Rec[]> {
    this.tables.add(table);
    return super.read(table, where, order, limit);
  }
}
