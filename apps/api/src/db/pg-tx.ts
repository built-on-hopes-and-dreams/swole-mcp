// The server's Tx (build spec §7.2): reads through the portable SQL builder inside the unit of work
// (so a handler sees committed data plus nothing staged: staged writes apply at flush), the change
// log through sync.change_sets and sync.change_rows. Every row read is parsed by its generated codec.
import {
  BaseTx,
  buildSelect,
  type ActorKind,
  type ChangeRowView,
  type ChangeSetQuery,
  type ChangeSetView,
  type Order,
  type Rec,
  type RowTable,
  type TxActor,
  type Where,
} from '@swole/shared';
import { CATALOGUE_ACCOUNT } from '@swole/shared';
import type { Sql } from './unit.js';
import { toWire } from './wire.js';

/** Rows asked about in one statement. */
const CHUNK = 1000;

interface ChangeSetRecord {
  id: string;
  command: string;
  actor_kind: ActorKind;
  actor_id: string;
  actor_name: string;
  input: unknown;
  issued_at: Date;
  committed_at: Date;
  seq: string | null;
  group_id: string | null;
  undoes_id: string | null;
  undone_by_id: string | null;
  undone_at: Date | null;
}

const SET_COLUMNS = (sql: Sql) => sql`
  s.id, s.command, s.actor_kind, s.actor_id, s.actor_name, s.input, s.issued_at, s.committed_at, s.seq::text as seq,
  s.group_id, s.undoes_id, s.undone_by_id, u.committed_at as undone_at`;

export const changeSetView = (r: ChangeSetRecord): ChangeSetView => ({
  id: r.id,
  command: r.command,
  actorKind: r.actor_kind,
  actorId: r.actor_id,
  actorName: r.actor_name,
  input: r.input,
  issuedAt: r.issued_at.toISOString(),
  committedAt: r.committed_at.toISOString(),
  seq: r.seq == null ? null : Number(r.seq),
  groupId: r.group_id,
  undoesId: r.undoes_id,
  undoneById: r.undone_by_id,
  undoneAt: r.undone_at?.toISOString() ?? null,
});

export class PgTx extends BaseTx {
  readonly sql: Sql;
  constructor(sql: Sql, owner: string, now: string, changeId: string, actor: TxActor) {
    super(owner, now, changeId, actor);
    this.sql = sql;
  }

  protected async read(table: string, where: Where, order: Order, limit?: number): Promise<Rec[]> {
    const q = buildSelect('pg', table, where, { order, limit });
    const rows = await this.sql.unsafe<{ r: Rec }[]>(q.text, q.params as never[]);
    return rows.map((x) => toWire(table as RowTable, x.r) as Rec);
  }

  /**
   * Catalogue food search (find_foods): every word in the current name or an alias (trigram-indexed
   * LIKE), else a close trigram match for spelling variants ("chapatti"), ranked by similarity, one
   * food per family (its main food when it matches).
   */
  override async searchFoods(query: string, limit: number): Promise<{ id: string; rank: number }[]> {
    const q = query.toLowerCase().trim();
    const words = q.split(/\s+/).filter(Boolean).map((w) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    const rows = await this.sql<{ id: string; rank: number }[]>`
      select id, rank from (
        select distinct on (fam) id, max(rank) over (partition by fam) as rank from (
          select f.id, coalesce(f.family_id, f.id) as fam, f.family_main,
                 greatest(extensions.similarity(r.name, ${q}), coalesce(max(extensions.similarity(a.alias, ${q})), 0))
                   + case when bool_or(r.name ilike all (${words}::text[]) or a.alias ilike all (${words}::text[])) then 1 else 0 end as rank
          from app.foods f
          join app.food_revisions r on r.owner_id = f.owner_id and r.food_id = f.id and r.revision = f.current_revision
          left join app.food_aliases a on a.owner_id = f.owner_id and a.food_id = f.id
          where f.owner_id = ${CATALOGUE_ACCOUNT}::uuid and f.archived_at is null
            and (r.name ilike all (${words}::text[]) or a.alias ilike all (${words}::text[]) or r.name operator(extensions.%) ${q} or a.alias operator(extensions.%) ${q})
          group by f.id, f.family_id, f.family_main, r.name
        ) matched
        -- One food per family: its main when the main matches, ranked by the family's best match.
        order by fam, family_main desc, rank desc
      ) hits order by rank desc, id limit ${limit}`;
    return rows.map((r) => ({ id: r.id, rank: Number(r.rank) }));
  }

  async changeSet(id: string): Promise<ChangeSetView | null> {
    const [r] = await this.sql<ChangeSetRecord[]>`
      select ${SET_COLUMNS(this.sql)} from sync.change_sets s
      left join sync.change_sets u on u.owner_id = s.owner_id and u.id = s.undone_by_id
      where s.owner_id = ${this.owner} and s.id = ${id} and s.status = 'committed'`;
    return r ? changeSetView(r) : null;
  }

  async changeSets(q: ChangeSetQuery): Promise<ChangeSetView[]> {
    const sql = this.sql;
    const rows = await sql<ChangeSetRecord[]>`
      select ${SET_COLUMNS(sql)} from sync.change_sets s
      left join sync.change_sets u on u.owner_id = s.owner_id and u.id = s.undone_by_id
      where s.owner_id = ${this.owner} and s.status = 'committed' and s.seq is not null
        ${q.actorKind ? sql`and s.actor_kind = ${q.actorKind}` : sql``}
        ${q.actorId ? sql`and s.actor_id = ${q.actorId}` : sql``}
        ${q.groupId ? sql`and s.group_id = ${q.groupId}` : sql``}
        ${q.before ? sql`and (s.committed_at, s.id) < (${q.before.at}::timestamptz, ${q.before.id}::uuid)` : sql``}
      order by s.committed_at desc, s.id desc
      limit ${q.limit}`;
    return rows.map(changeSetView);
  }

  async groupUndoSize(groupId: string): Promise<number> {
    const [r] = await this.sql<{ n: number }[]>`select sync.group_undo_size(${groupId}::uuid) as n`;
    return r!.n;
  }

  async changeRows(changeSetId: string): Promise<ChangeRowView[]> {
    const rows = await this.sql<{ seq: string; ord: number; tbl: string; row_key: Rec; op: 'i' | 'u' | 'd'; cols: string[] | null; system_only: boolean; before: Rec | null; after: Rec | null }[]>`
      select seq::text as seq, ord, tbl, row_key, op, cols, system_only, before, after from sync.change_rows
      where owner_id = ${this.owner} and change_set_id = ${changeSetId} order by seq, ord`;
    return rows.map((r) => ({
      seq: Number(r.seq),
      ord: r.ord,
      tbl: r.tbl,
      rowKey: r.row_key,
      op: r.op,
      cols: r.cols,
      systemOnly: r.system_only,
      before: r.before && toWire(r.tbl as RowTable, r.before),
      after: r.after && toWire(r.tbl as RowTable, r.after),
    }));
  }

  async changedSince<R extends Pick<ChangeRowView, 'tbl' | 'rowKey'>>(rows: readonly R[], seq: number, except: readonly string[]): Promise<R | null> {
    for (let from = 0; from < rows.length; from += CHUNK) {
      const some = rows.slice(from, from + CHUNK);
      const [hit] = await this.sql<{ n: number }[]>`
        select w.n::int as n from jsonb_array_elements(${this.sql.json(some.map((r) => [r.tbl, r.rowKey]) as never)}::jsonb) with ordinality w(r, n)
        where exists (select 1 from sync.change_rows c where c.owner_id = ${this.owner} and c.tbl = w.r ->> 0 and c.row_key = w.r -> 1
          and c.seq > ${seq} and not c.system_only and c.change_set_id <> all(${except as string[]}::uuid[]))
        order by w.n limit 1`;
      if (hit) return some[hit.n - 1]!;
    }
    return null;
  }

  async logHorizon(): Promise<number> {
    const [r] = await this.sql<{ s: string }[]>`select min_seq::text as s from sync.state where owner_id = ${this.owner}`;
    return r ? Number(r.s) : 0;
  }

  async seq(): Promise<number> {
    const [r] = await this.sql<{ s: string }[]>`select sync.next_seq(${this.owner}::uuid)::text as s`;
    return Number(r!.s);
  }
}
