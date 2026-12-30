/**
 * An in-memory store with the server's semantics, for the shared tests: rows by table and key,
 * foreign-key cascades and set-nulls from the generated schema, change numbers stamped per command
 * (a root's version is the newest change number in its aggregate), and a change log for undo and
 * the audit. `runCommand` runs one command as the API's runner does: parse, run, write, answer.
 * Not used by the app or the API.
 */
import { CommandError, type CommandDef, type Notice } from '../commands/define.ts';
import { AGGREGATES, keyOfRow, type AggregateName, type DomainOf } from './aggregates.ts';
import { OWNED_TABLES, CATALOGUE_ACCOUNT } from './registry.ts';
import { SCHEMA } from './schema.gen.ts';
import { compareInstants } from './time.ts';
import { compareBy, matches, sameCell, type Order, type Rec, type Where } from './sql.ts';
import { BaseTx, olderThan, writeOrder, type ChangeRowView, type ChangeSetQuery, type ChangeSetView, type TxActor } from './tx.ts';

/** Rows and change sets are plain JSON values, so a JSON round trip is an exact copy. */
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

type Fk = { columns: readonly string[]; refTable: string; refColumns: readonly string[]; onDelete: string; setNullColumns: readonly string[] | null };
const S = SCHEMA as unknown as Record<string, { primaryKey: readonly string[]; columns: readonly { name: string; generated: string | null }[]; foreignKeys: readonly Fk[] }>;
const pkText = (t: string, r: Rec) => JSON.stringify(S[t]!.primaryKey.map((c) => r[c] ?? null));
const reg = new Map(OWNED_TABLES.map((t) => [t.name, t]));

export class MemDb {
  readonly tables = new Map<string, Map<string, Rec>>();
  readonly seqs = new Map<string, number>();
  readonly sets: (ChangeSetView & { owner: string })[] = [];
  readonly rows: (ChangeRowView & { owner: string; changeSetId: string })[] = [];
  /** Each owner's log horizon (the server's `sync.state.min_seq`): tests set it to stand for retention. */
  readonly horizons = new Map<string, number>();

  table(t: string) {
    return this.tables.get(t) ?? this.tables.set(t, new Map()).get(t)!;
  }
  all(t: string): Rec[] {
    return [...this.table(t).values()];
  }
  /** Writes an aggregate directly (fixtures, the catalogue), unlogged. */
  seed<A extends AggregateName>(a: A, value: DomainOf<A>, owner: string, extra: Rec = {}) {
    const rows = AGGREGATES[a].toRows(owner, value as never, {});
    for (const [t, list] of Object.entries(rows))
      for (const r of list) this.table(t).set(pkText(t, r), { ...withGenerated(t, { ...r, ...(t === AGGREGATES[a].root ? extra : {}) }), seq: 0, ...(reg.get(t)?.root ? {} : { version: 0 }) });
  }
}

function withGenerated(t: string, r: Rec): Rec {
  const out = { ...r };
  for (const c of S[t]!.columns) {
    if (!c.generated) continue;
    if (c.name.endsWith('_owner_id')) {
      const base = c.name.replace(/_owner_id$/, '');
      const idCol = `${base}_id` in out ? `${base}_id` : `${base}_food_id`;
      const id = String(out[idCol] ?? '');
      out[c.name] = id.startsWith('cat-') || id.startsWith('f-') ? CATALOGUE_ACCOUNT : out.owner_id;
    } else if (c.name === 'day') {
      // Sleep belongs to its waking date (end at its offset); everything else to its own time.
      const at = (out.end_at ?? out.started_at ?? out.at) as string | undefined;
      const off = Number(out.end_offset_min ?? out.utc_offset_min ?? 0);
      out.day = at ? new Date(Date.parse(at) + off * 60_000).toISOString().slice(0, 10) : null;
    }
  }
  return out;
}

export class MemTx extends BaseTx {
  readonly db: MemDb;
  constructor(db: MemDb, owner: string, now: string, changeId: string, actor: TxActor) {
    super(owner, now, changeId, actor);
    this.db = db;
  }
  protected async read(table: string, where: Where, order: Order, limit?: number): Promise<Rec[]> {
    const rows = this.db.all(table).filter((r) => matches(table, r, where));
    rows.sort(compareBy(table, [...order, ...S[table]!.primaryKey.map((c) => [c, 'asc'] as const)]));
    return copy(limit == null ? rows : rows.slice(0, limit));
  }
  async changeSet(id: string) {
    const s = this.db.sets.find((x) => x.owner === this.owner && x.id === id);
    return s ? copy(s) : null;
  }
  async changeSets(q: ChangeSetQuery) {
    return this.db.sets
      .filter((s) => s.owner === this.owner && s.seq != null && (!q.actorKind || s.actorKind === q.actorKind) && (!q.actorId || s.actorId === q.actorId) && (!q.groupId || s.groupId === q.groupId))
      .filter((s) => olderThan(s, q.before))
      .sort((a, b) => compareInstants(b.committedAt, a.committedAt) || b.id.localeCompare(a.id))
      .slice(0, q.limit);
  }
  async groupUndoSize(groupId: string) {
    return this.db.sets.filter((s) => s.owner === this.owner && s.seq != null && s.groupId === groupId && !s.undoneById && !s.undoesId).length;
  }
  async changeRows(changeSetId: string) {
    return this.db.rows.filter((r) => r.owner === this.owner && r.changeSetId === changeSetId).sort((a, b) => a.seq - b.seq || a.ord - b.ord);
  }
  async changedSince<R extends Pick<ChangeRowView, 'tbl' | 'rowKey'>>(rows: readonly R[], seq: number, except: readonly string[]) {
    const text = (r: Pick<ChangeRowView, 'tbl' | 'rowKey'>) => `${r.tbl}|${JSON.stringify(r.rowKey)}`;
    const later = new Set(this.db.rows.filter((r) => r.owner === this.owner && !r.systemOnly && r.seq > seq && !except.includes(r.changeSetId)).map(text));
    return rows.find((r) => later.has(text(r))) ?? null;
  }
  async logHorizon() {
    return this.db.horizons.get(this.owner) ?? 0;
  }
  /** Every word in the current revision's name or an alias (any case), names matched first. */
  override async searchFoods(query: string, limit: number) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const hits: { id: string; rank: number }[] = [];
    for (const f of this.db.all('foods')) {
      if (f.owner_id !== CATALOGUE_ACCOUNT || f.archived_at != null) continue;
      const rev = this.db.all('food_revisions').find((r) => r.owner_id === CATALOGUE_ACCOUNT && r.food_id === f.id && r.revision === f.current_revision);
      const name = String(rev?.name ?? '').toLowerCase();
      const aliases = this.db.all('food_aliases').filter((a) => a.food_id === f.id).map((a) => String(a.alias).toLowerCase());
      if (words.every((w) => name.includes(w))) hits.push({ id: String(f.id), rank: 2 });
      else if (aliases.some((a) => words.every((w) => a.includes(w)))) hits.push({ id: String(f.id), rank: 1 });
    }
    return hits.sort((a, b) => b.rank - a.rank || a.id.localeCompare(b.id)).slice(0, limit);
  }
  async seq() {
    return (this.db.seqs.get(this.owner) ?? 0) + 1;
  }
}

/** Applies a command's staged writes: cascades, stamps and the change log, all or nothing. */
function commit(db: MemDb, tx: MemTx, set: ChangeSetView & { owner: string }): number | null {
  const snapshot = new Map([...db.tables].map(([t, m]) => [t, new Map(m)]));
  const seq = (db.seqs.get(tx.owner) ?? 0) + 1;
  const logged: (ChangeRowView & { owner: string; changeSetId: string })[] = [];
  const touchedRoots = new Set<string>();
  const log = (tbl: string, op: 'i' | 'u' | 'd', before: Rec | null, after: Rec | null) => {
    const src = (after ?? before)!;
    const cols = op === 'u' ? Object.keys(after!).filter((c) => c !== 'seq' && c !== 'version' && !sameCell(tbl, c, before![c], after![c])).sort() : null;
    logged.push({ owner: tx.owner, changeSetId: set.id, seq, ord: logged.length + 1, tbl, rowKey: keyOfRow(tbl, src), op, cols, systemOnly: false, before, after });
    const r = reg.get(tbl)!;
    if (r.root) {
      const rootKey = r.rootFk ? { owner_id: src.owner_id, [r.rootKey!]: src[r.rootFk] } : { owner_id: src.owner_id };
      touchedRoots.add(JSON.stringify([r.root, rootKey]));
    } else touchedRoots.add(JSON.stringify([tbl, keyOfRow(tbl, src)]));
  };
  const remove = (t: string, row: Rec) => {
    db.table(t).delete(pkText(t, row));
    log(t, 'd', row, null);
    for (const [child, def] of Object.entries(S)) {
      if (!reg.has(child)) continue;
      for (const fk of def.foreignKeys) {
        if (fk.refTable !== t) continue;
        for (const r of db.all(child)) {
          if (!fk.columns.every((c, i) => r[c] != null && r[c] === row[fk.refColumns[i]!])) continue;
          if (fk.onDelete === 'cascade') remove(child, r);
          else if (fk.onDelete === 'set null') {
            const next: Rec = { ...r, seq };
            for (const c of fk.setNullColumns ?? fk.columns) next[c] = null;
            db.table(child).set(pkText(child, next), next);
            log(child, 'u', r, next);
          }
          // A no-action reference is checked by Postgres at the end of the statement, after every cascade: the server enforces it.
        }
      }
    }
  };
  try {
    for (const op of writeOrder(tx.staged)) {
      const t = op.table;
      if (op.op === 'insert') {
        if (db.table(t).has(pkText(t, op.row))) throw new CommandError('conflict', `${t} ${pkText(t, op.row)} exists`, { table: t });
        const row = { ...withGenerated(t, op.row), seq, ...(reg.get(t)?.root ? {} : { version: seq }) };
        db.table(t).set(pkText(t, row), row);
        log(t, 'i', null, row);
      } else if (op.op === 'update') {
        const cur = db.all(t).find((r) => matches(t, r, op.key as Where));
        if (!cur) throw new CommandError('not_found', `No ${t} row ${JSON.stringify(op.key)}`, { table: t });
        const next = withGenerated(t, { ...cur, ...op.patch, seq });
        if (Object.keys(op.patch).every((c) => sameCell(t, c, cur[c], next[c]))) continue;
        db.table(t).set(pkText(t, next), next);
        log(t, 'u', cur, next);
      } else {
        const cur = db.all(t).find((r) => matches(t, r, op.key as Where));
        if (cur) remove(t, cur);
      }
    }
    if (!logged.length) return null;
    for (const k of touchedRoots) {
      const [root, key] = JSON.parse(k) as [string, Rec];
      const r = db.all(root).find((x) => matches(root, x, key as Where));
      if (!r || r.version === seq) continue;
      const next = { ...r, version: seq, seq };
      db.table(root).set(pkText(root, next), next);
      logged.push({ owner: tx.owner, changeSetId: set.id, seq, ord: logged.length + 1, tbl: root, rowKey: keyOfRow(root, r), op: 'u', cols: ['version'], systemOnly: true, before: r, after: next });
    }
    db.seqs.set(tx.owner, seq);
    db.rows.push(...logged);
    return seq;
  } catch (e) {
    for (const [t, m] of snapshot) db.tables.set(t, m);
    throw e;
  }
}

export interface MemRun {
  output: unknown;
  notices: Notice[];
  seq: number | null;
  changeId: string;
  tx: MemTx;
}

/** Runs one command against the store (agents: idempotency key and scope checks as the API's runner). */
export async function runMem(
  db: MemDb,
  def: CommandDef,
  raw: unknown,
  o: { owner: string; actor: TxActor; now: string; changeId: string; groupId?: string },
): Promise<MemRun> {
  if (!def.actors.includes(o.actor.kind as 'app' | 'agent')) throw new CommandError('forbidden', `${def.name} isn't for ${o.actor.kind}s`);
  if (o.actor.kind === 'agent' && !def.scopes.some((s) => o.actor.scopes.includes(s))) throw new CommandError('forbidden', `needs ${def.scopes.join(' or ')}`);
  const parsed = def.input.safeParse(raw ?? {});
  if (!parsed.success) {
    const i = parsed.error.issues[0]!;
    throw new CommandError('invalid', `${i.path.join('.')}: ${i.message}`, { path: i.path.map((p) => (typeof p === 'symbol' ? String(p) : p)) });
  }
  const tx = new MemTx(db, o.owner, o.now, o.changeId, o.actor);
  const out = (await def.run(parsed.data as never, tx)) as Rec;
  const set: ChangeSetView & { owner: string } = {
    owner: o.owner,
    id: o.changeId,
    command: def.name,
    actorKind: o.actor.kind,
    actorId: o.actor.id,
    actorName: o.actor.name,
    input: parsed.data,
    issuedAt: o.now,
    committedAt: o.now,
    seq: null,
    groupId: o.groupId ?? null,
    undoesId: tx.undone[0] ?? null,
    undoneById: null,
    undoneAt: null,
  };
  const seq = commit(db, tx, set);
  set.seq = seq;
  db.sets.push(set);
  for (const id of tx.undone) {
    const t = db.sets.find((x) => x.owner === o.owner && x.id === id);
    if (t) Object.assign(t, { undoneById: o.changeId, undoneAt: o.now });
  }
  const notices = [...((out.notices as Notice[] | undefined) ?? []), ...tx.notices];
  const output = await tx.resolveVersions(JSON.parse(JSON.stringify({ ...out, ...(out.notices ? { notices } : {}) })) as Rec);
  return { output, notices, seq, changeId: o.changeId, tx };
}
