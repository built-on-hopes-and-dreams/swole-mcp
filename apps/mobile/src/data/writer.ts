/**
 * The phone's generic commit (build spec §6.4, §7.4): a command's staged writes applied to the mirror
 * in registry rank order (`writeOrder`, the server's), each one recorded three times:
 * - `_shadow`: the server-confirmed row, copied the first time a pending command touches the key;
 * - `_pending_writes`: what the command changed, for the rebuild after the server answers;
 * - `_undo`: the before and after images, for Undo before and after the acknowledgement.
 * Cascades are recorded explicitly, never left to SQLite: a delete first deletes (or nulls) the rows
 * that reference it through the generated FK graph, children first, and an update of referenced
 * columns first updates the rows that follow it (ON UPDATE CASCADE). No per-table code.
 */
import { CommandError, SCHEMA, writeOrder, type BaseTx, type Rec } from '@swole/shared';
import { FK_GRAPH, type MirrorFk } from './mirror.gen';
import { deleteStored, insertStored, keyColumns, keyFromText, keyOf, keyText, sameStored, storedRow, toStored, updateStored } from './rows';
import type { SqlDb, SqlValue } from './sqlite';

interface ColumnDef {
  name: string;
  type: string;
  generated: string | null;
  default: string | null;
}
const columnsOf = (t: string) => (SCHEMA as unknown as Record<string, { columns: readonly ColumnDef[]; write: readonly string[] }>)[t]!;

/** The mirror's foreign keys by the table they refer to (catalogue references are the server's). The engine's one FK-graph walk, down here and up in `parentFkOf`. */
const REFERRERS = new Map<string, MirrorFk[]>();
for (const fk of FK_GRAPH) if (!fk.catalogueRef) (REFERRERS.get(fk.refTable) ?? REFERRERS.set(fk.refTable, []).get(fk.refTable)!).push(fk);
export const referrersOf = (t: string): readonly MirrorFk[] => REFERRERS.get(t) ?? [];

/** The walk's other direction: the foreign key a row is deleted with (its cascading one to its parent); null at a root. */
const PARENT_FK = new Map<string, MirrorFk>();
for (const fk of FK_GRAPH) if (!fk.catalogueRef && fk.onDelete === 'cascade' && !PARENT_FK.has(fk.table)) PARENT_FK.set(fk.table, fk);
export const parentFkOf = (t: string): MirrorFk | null => PARENT_FK.get(t) ?? null;

/** The key of the row `child` refers to through `fk` (the referenced table's key columns). */
export function referencedKey(fk: MirrorFk, child: Rec): Rec {
  const ref: Rec = Object.fromEntries(fk.refColumns.map((c, i) => [c, child[fk.columns[i]!]]));
  return Object.fromEntries(keyColumns(fk.refTable).map((c) => [c, ref[c]]));
}

/** The rows that refer to `parent` through `fk`. */
export function referencingRows(sql: SqlDb, fk: MirrorFk, parent: Rec): Rec[] {
  if (fk.refColumns.some((c) => parent[c] == null)) return [];
  const params = fk.refColumns.map((c) => toStored(fk.refTable, { [c]: parent[c] })[c] as SqlValue);
  return sql.getAllSync<Rec>(`SELECT * FROM "${fk.table}" WHERE ${fk.columns.map((c) => `"${c}" = ?`).join(' AND ')}`, ...params);
}

export interface WriteTarget {
  /** The mutation the writes belong to (a coalesced command writes into the one it joins). */
  mutationId: number;
  /** Its change id (Undo reads `_undo` by it). */
  changeId: string;
  /** Coalescing: an update of a key the mutation already updated merges into that write. */
  merge: boolean;
}

/** One recorded write, for the rebuild and for listeners. */
export interface RecordedWrite {
  tbl: string;
  rowKey: string;
  op: 'i' | 'u' | 'd';
}

export class LocalWriter {
  private readonly sql: SqlDb;
  private readonly target: WriteTarget;
  private readonly now: string;
  readonly tables = new Set<string>();
  readonly writes: RecordedWrite[] = [];
  private ordWrite: number;
  private ordUndo: number;

  constructor(sql: SqlDb, target: WriteTarget, now: string) {
    this.sql = sql;
    this.target = target;
    this.now = now;
    this.ordWrite = sql.getFirstSync<{ n: number }>('SELECT coalesce(max(ord), 0) AS n FROM _pending_writes WHERE mutation_id = ?', target.mutationId)!.n;
    this.ordUndo = sql.getFirstSync<{ n: number }>('SELECT coalesce(max(ord), 0) AS n FROM _undo WHERE change_id = ?', target.changeId)!.n;
  }

  /** Applies every staged write of a handler run. */
  apply(tx: BaseTx): void {
    for (const op of writeOrder(tx.staged)) {
      if (op.op === 'insert') this.insert(op.table, op.row);
      else if (op.op === 'update') this.update(op.table, op.key, op.patch);
      else {
        const cur = storedRow(this.sql, op.table, op.key);
        if (cur) this.remove(op.table, cur);
      }
    }
  }

  insert(t: string, row: Rec): void {
    const full: Rec = { ...row };
    // A function default (now()) is the server's: on the phone it is the command's time.
    for (const c of columnsOf(t).columns) if (!(c.name in full) && c.default === 'now()' && !c.generated) full[c.name] = this.now;
    if (storedRow(this.sql, t, full)) throw new CommandError('conflict', `That ${t.replace(/_/g, ' ')} row already exists`, { table: t });
    const written = Object.fromEntries(columnsOf(t).write.filter((c) => c in full).map((c) => [c, full[c]]));
    const key = keyText(t, written);
    this.record(t, key, 'i', written, null);
    insertStored(this.sql, t, written);
    this.recordAfter(t, written);
  }

  update(t: string, key: Rec, patch: Rec): void {
    const cur = storedRow(this.sql, t, key);
    if (!cur) throw new CommandError('not_found', `That ${t.replace(/_/g, ' ').replace(/s$/, '')} no longer exists`, { table: t, key });
    const changed = Object.fromEntries(Object.entries(patch).filter(([c, v]) => !sameStored(t, c, cur[c], v)));
    if (!Object.keys(changed).length) return;
    // Rows that reference the changed columns with ON UPDATE CASCADE follow first (recorded as their own writes).
    for (const fk of referrersOf(t)) {
      if (fk.onUpdate !== 'cascade' || !fk.refColumns.some((c) => c in changed)) continue;
      for (const child of referencingRows(this.sql, fk, cur)) {
        const childPatch = Object.fromEntries(fk.columns.map((c, i) => [c, fk.refColumns[i]! in changed ? changed[fk.refColumns[i]!] : cur[fk.refColumns[i]!]]));
        this.update(fk.table, keyOf(fk.table, child), childPatch);
      }
    }
    this.record(t, keyText(t, cur), 'u', changed, cur);
    updateStored(this.sql, t, cur, changed);
    this.recordAfter(t, cur);
  }

  /** Deletes a row and, first, what references it: cascades deleted, SET NULL references nulled (children first). */
  remove(t: string, row: Rec): void {
    for (const fk of referrersOf(t)) {
      if (fk.onDelete !== 'cascade' && fk.onDelete !== 'set null') continue;
      for (const child of referencingRows(this.sql, fk, row)) {
        if (fk.onDelete === 'cascade') {
          const still = storedRow(this.sql, fk.table, child);
          if (still) this.remove(fk.table, still);
        } else {
          const cols = fk.setNullColumns ?? fk.columns.filter((c) => c !== 'owner_id');
          this.update(fk.table, keyOf(fk.table, child), Object.fromEntries(cols.map((c) => [c, null])));
        }
      }
      // A no-action reference stays: the commit's foreign key check refuses the delete, as the server does.
    }
    this.record(t, keyText(t, row), 'd', null, row);
    deleteStored(this.sql, t, row);
  }

  private record(t: string, rowKey: string, op: 'i' | 'u' | 'd', cols: Rec | null, before: Rec | null): void {
    this.tables.add(t);
    this.writes.push({ tbl: t, rowKey, op });
    // The server's row, the first time a pending command touches this key (null: the server has none).
    const shadowed = this.sql.getFirstSync('SELECT 1 FROM _shadow WHERE tbl = ? AND row_key = ?', t, rowKey);
    if (!shadowed) {
      const server = storedRow(this.sql, t, keyFromText(t, rowKey));
      this.sql.runSync('INSERT INTO _shadow (tbl, row_key, row) VALUES (?, ?, ?)', t, rowKey, server ? JSON.stringify(server) : null);
    }
    const colsJson = cols == null ? null : JSON.stringify(toStored(t, cols));
    const merged =
      this.target.merge && op === 'u'
        ? this.sql.getFirstSync<{ ord: number; cols: string }>(
            `SELECT ord, cols FROM _pending_writes WHERE mutation_id = ? AND tbl = ? AND row_key = ? AND op = 'u' ORDER BY ord DESC LIMIT 1`,
            this.target.mutationId,
            t,
            rowKey,
          )
        : null;
    if (merged) {
      const next = { ...(JSON.parse(merged.cols) as Rec), ...(JSON.parse(colsJson!) as Rec) };
      this.sql.runSync('UPDATE _pending_writes SET cols = ? WHERE mutation_id = ? AND ord = ?', JSON.stringify(next), this.target.mutationId, merged.ord);
    } else {
      this.sql.runSync(
        'INSERT INTO _pending_writes (mutation_id, ord, tbl, row_key, op, cols) VALUES (?, ?, ?, ?, ?, ?)',
        this.target.mutationId,
        ++this.ordWrite,
        t,
        rowKey,
        op,
        colsJson,
      );
    }
    const undo =
      this.target.merge && op === 'u'
        ? this.sql.getFirstSync<{ ord: number; cols: string | null }>(`SELECT ord, cols FROM _undo WHERE change_id = ? AND tbl = ? AND row_key = ? AND op = 'u'`, this.target.changeId, t, rowKey)
        : null;
    if (undo) {
      const all = [...new Set([...(JSON.parse(undo.cols ?? '[]') as string[]), ...Object.keys(cols ?? {})])].sort();
      this.sql.runSync('UPDATE _undo SET cols = ? WHERE change_id = ? AND ord = ?', JSON.stringify(all), this.target.changeId, undo.ord);
      this.pendingAfter = { changeId: this.target.changeId, ord: undo.ord };
    } else {
      const ord = ++this.ordUndo;
      this.sql.runSync(
        'INSERT INTO _undo (change_id, ord, tbl, row_key, op, cols, before, after) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)',
        this.target.changeId,
        ord,
        t,
        rowKey,
        op,
        op === 'u' ? JSON.stringify(Object.keys(cols ?? {}).sort()) : null,
        before ? JSON.stringify(before) : null,
      );
      this.pendingAfter = op === 'd' ? null : { changeId: this.target.changeId, ord };
    }
  }

  private pendingAfter: { changeId: string; ord: number } | null = null;

  /** The row as written, as the undo record's after-image. */
  private recordAfter(t: string, keyRow: Rec): void {
    if (!this.pendingAfter) return;
    const after = storedRow(this.sql, t, keyRow);
    this.sql.runSync('UPDATE _undo SET after = ? WHERE change_id = ? AND ord = ?', after ? JSON.stringify(after) : null, this.pendingAfter.changeId, this.pendingAfter.ord);
    this.pendingAfter = null;
  }
}
