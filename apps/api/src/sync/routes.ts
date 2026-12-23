// The change-log sync protocol (build spec §5): register a local database, push its mutations (each
// one a command, exactly once, in order), pull the log after a cursor, snapshot the tables when the
// cursor is older than the log, and the device's push token. App sessions only (protectedScope).
import { accountExists, accountGone } from '../account/routes.js';
import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import {
  OWNED_TABLES,
  SCHEMA,
  SYNC_PROTOCOL,
  SYNC_PULL_LIMIT,
  SYNC_SNAPSHOT_LIMIT,
  commandByName,
  pushTokenSchema,
  syncPushRequestSchema,
  syncRegisterSchema,
  type ApiError,
  type RowTable,
  type SyncPullResponse,
  type SyncPullRow,
  type SyncPushResponse,
  type SyncSnapshotPlace,
  type SyncSnapshotResponse,
  type SyncSnapshotTableResponse,
  syncSnapshotPlaceSchema,
} from '@swole/shared';
import { MutationGap, UnknownClient, runMutation, type MutationResult } from '../commands/runner.js';
import type { Db } from '../db/client.js';
import { appActor, readUnit, type Sql } from '../db/unit.js';
import { toWire } from '../db/wire.js';

/** A unit of work found the account deleted (its devices sign out). */
const GONE = Symbol('account deleted');
const bad = (reply: FastifyReply, message: string, code = 'invalid') => reply.code(400).send({ error: 'bad_request', code, message } satisfies ApiError);
const upgrade = (reply: FastifyReply) =>
  reply.code(426).send({ error: 'upgrade_required', code: 'upgrade_required', message: `This server speaks sync protocol ${SYNC_PROTOCOL}. Update Swole to keep syncing.` });

/** A query value that is JSON, or undefined when it isn't. */
const jsonOf = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEQ = /^\d{1,15}$/;

/** Tables in the order a snapshot sends them (registry rank: parents first). */
const SNAPSHOT_TABLES = OWNED_TABLES.map((t) => t.name);
const columnsOf = (t: string) => (SCHEMA as Record<string, { columns: readonly { name: string; type: string }[]; primaryKey: readonly string[] }>)[t]!;

/** The newest catalogue releases (§5.9): a pull page names them so the phone fetches the catalogue first. */
async function catalogRevs(sql: Sql) {
  const rows = await sql<{ domain: 'exercises' | 'foods'; rev: number }[]>`select domain, max(rev)::int as rev from app.catalog_releases group by domain`;
  const out = { exercises: 0, foods: 0 };
  for (const r of rows) out[r.domain] = r.rev;
  return out;
}

/** One pull page (§5.3), in one snapshot: never splits a change number, the last image per key wins. */
export async function pullPage(sql: Sql, owner: string, clientId: string, cursor: number, limit: number): Promise<SyncPullResponse> {
  const [state] = await sql<{ seq: string; min_seq: string }[]>`select seq::text as seq, min_seq::text as min_seq from sync.state where owner_id = ${owner}`;
  const head = Number(state?.seq ?? 0);
  if (cursor < Number(state?.min_seq ?? 0)) return { reset: true };
  const [client] = await sql<{ last: string }[]>`select last_mutation_id::text as last from sync.clients where id = ${clientId}`;
  // Ordered by the number itself (an alias `seq` of seq::text would sort as text: 10 before 9).
  const groups = await sql<{ seq: string; n: number }[]>`
    select r.seq::text as seq, count(*)::int as n from sync.change_rows r where r.owner_id = ${owner} and r.seq > ${cursor} and r.seq <= ${head}
    group by r.seq order by r.seq limit ${limit + 1}`;
  let hi = cursor;
  let total = 0;
  for (const g of groups) {
    if (total > 0 && total + g.n > limit) break;
    total += g.n;
    hi = Number(g.seq);
  }
  const rows = hi > cursor
    ? await sql<{ tbl: string; row_key: Record<string, unknown>; op: 'i' | 'u' | 'd'; after: Record<string, unknown> | null; cols: string[] | null; seq: string; actor_kind: 'app' | 'agent' | 'system'; actor_name: string; client_id: string | null }[]>`
        select distinct on (r.tbl, r.row_key) r.tbl, r.row_key, r.op, r.after, r.cols, r.seq::text as seq, s.actor_kind, s.actor_name, s.client_id
        from sync.change_rows r join sync.change_sets s on s.owner_id = r.owner_id and s.id = r.change_set_id
        where r.owner_id = ${owner} and r.seq > ${cursor} and r.seq <= ${hi}
        order by r.tbl, r.row_key, r.seq desc, r.ord desc`
    : [];
  const more = hi < head && groups.length > 0 && Number(groups.at(-1)!.seq) > hi;
  const out: SyncPullRow[] = rows
    .map((r) => ({
      tbl: r.tbl,
      key: r.row_key,
      op: r.op === 'd' ? ('delete' as const) : ('upsert' as const),
      ...(r.op === 'd' ? {} : { row: toWire(r.tbl as RowTable, r.after!) as Record<string, unknown> }),
      seq: Number(r.seq),
      by: { kind: r.actor_kind, name: r.actor_name, clientId: r.client_id },
      ...(r.op === 'u' && r.cols ? { cols: r.cols } : {}),
    }))
    .sort((a, b) => a.seq - b.seq);
  return {
    rows: out,
    cursor: more ? hi : Math.max(cursor, head),
    more,
    ...(more ? {} : { lastMutationId: Number(client?.last ?? 0) }),
    catalog: await catalogRevs(sql),
  };
}

/** A table's rows of an owner at change number `s` ($1, $2), after a key (its values pushed to `params`), and their key order. */
function snapshotRows(table: string, after: Record<string, unknown> | null, params: unknown[]) {
  const def = columnsOf(table);
  const keyCols = def.primaryKey.filter((c) => c !== 'owner_id');
  const typeOf = (c: string) => def.columns.find((x) => x.name === c)!.type;
  let cond = '';
  if (after && keyCols.length) {
    const ph = keyCols.map((c) => {
      params.push(after[c]);
      return `$${params.length}::${typeOf(c)}`;
    });
    cond = ` and (${keyCols.map((c) => `t."${c}"`).join(', ')}) > (${ph.join(', ')})`;
  }
  return { keyCols, from: `app."${table}" t where t."owner_id" = $1 and t."seq" <= $2${cond}`, order: keyCols.length ? keyCols.map((c) => `t."${c}"`).join(', ') : 't."owner_id"' };
}

/**
 * One snapshot page (§5.4): the owner's rows at change number `s` from a place on, `limit` in all, across
 * as many tables as they fill. Two statements whatever the number of tables: how many rows each table
 * has, then the rows of exactly the tables that fit.
 */
export async function snapshotPage(sql: Sql, owner: string, from: SyncSnapshotPlace, s: number, limit: number): Promise<SyncSnapshotResponse> {
  const first = SNAPSHOT_TABLES.indexOf(from.table);
  const after = (i: number) => (i === first ? from.after : null);
  const counted: unknown[] = [owner, s];
  const counts = await sql.unsafe<{ i: number; n: number }[]>(
    SNAPSHOT_TABLES.slice(first).map((t, k) => `select ${first + k} as i, count(*)::int as n from ${snapshotRows(t, after(first + k), counted).from}`).join(' union all '),
    counted as never[],
  );
  const take: { i: number; n: number }[] = [];
  let left = limit;
  let next: number | null = null;
  for (const c of counts.filter((x) => x.n > 0).sort((a, b) => a.i - b.i)) {
    if (left === 0) {
      next = c.i;
      break;
    }
    const n = Math.min(c.n, left);
    take.push({ i: c.i, n });
    left -= n;
    if (n < c.n) {
      next = c.i;
      break;
    }
  }
  const params: unknown[] = [owner, s];
  const rows = take.length
    ? await sql.unsafe<{ i: number; r: Record<string, unknown> }[]>(
        `select i, r from (${take
          .map(({ i, n }) => {
            const q = snapshotRows(SNAPSHOT_TABLES[i]!, after(i), params);
            return `(select ${i} as i, row_number() over (order by ${q.order}) as n, to_jsonb(t) as r from ${q.from} order by ${q.order} limit ${n})`;
          })
          .join(' union all ')}) p order by i, n`,
        params as never[],
      )
    : [];
  const tables = take.map(({ i }) => {
    const table = SNAPSHOT_TABLES[i]!;
    return { table, rows: rows.filter((x) => x.i === i).map((x) => toWire(table as RowTable, x.r) as Record<string, unknown>) };
  });
  const last = tables.at(-1);
  // Cut inside its last table: the next page goes on after that table's last row (or where this one began,
  // when a save took every row counted past `s` before they were read; the pull brings those).
  const cut = next !== null && last?.table === SNAPSHOT_TABLES[next];
  const end = last?.rows.at(-1);
  const { keyCols } = snapshotRows(SNAPSHOT_TABLES[next ?? first]!, null, []);
  return { s, tables, next: next === null ? null : { table: SNAPSHOT_TABLES[next]!, after: !cut ? null : end ? Object.fromEntries(keyCols.map((c) => [c, end[c]])) : after(next) } };
}

/** One table's page, as app build 9 asks (SyncSnapshotTableResponse); goes once no phone runs it. */
async function snapshotTable(sql: Sql, owner: string, table: string, after: Record<string, unknown> | null, s: number, limit: number): Promise<SyncSnapshotTableResponse> {
  const params: unknown[] = [owner, s];
  const { keyCols, from, order } = snapshotRows(table, after, params);
  params.push(limit);
  const rows = await sql.unsafe<{ r: Record<string, unknown> }[]>(
    `select to_jsonb(t) as r from ${from} order by ${order} limit $${params.length}`,
    params as never[],
  );
  const wire = rows.map((x) => toWire(table as RowTable, x.r) as Record<string, unknown>);
  const full = wire.length === limit && keyCols.length > 0;
  const i = SNAPSHOT_TABLES.indexOf(table);
  return {
    table,
    s,
    rows: wire,
    after: full ? Object.fromEntries(keyCols.map((c) => [c, wire.at(-1)![c]])) : null,
    next: full ? table : (SNAPSHOT_TABLES[i + 1] ?? null),
  };
}

export const syncRoutes =
  (db: () => Db, o: { report?: (e: unknown) => void } = {}): FastifyPluginAsync =>
  async (app) => {
    app.post('/v1/sync/register', async (req, reply) => {
      const p = syncRegisterSchema.safeParse(req.body ?? {});
      if (!p.success) return bad(reply, p.error.issues[0]?.message ?? 'Invalid registration');
      if (p.data.protocol !== SYNC_PROTOCOL) return upgrade(reply);
      const user = req.auth.claims.sub;
      const r = p.data;
      const last = await db().begin(async (sql) => {
        await sql`select sync.begin(${user}::uuid, 'app', ${r.clientId}, 'app', null, null, ${r.clientId}::uuid)`;
        if (!(await accountExists(sql, user))) return GONE;
        await sql`
          insert into app.devices (owner_id, id, platform, name, app_version) values (${user}, ${r.deviceId}, ${r.platform}, ${r.name}, ${r.appVersion})
          on conflict (owner_id, id) do update set platform = excluded.platform, name = excluded.name, app_version = excluded.app_version, last_seen_at = now()`;
        await sql`insert into sync.clients (id, owner_id, device_id, protocol) values (${r.clientId}, ${user}, ${r.deviceId}, ${r.protocol}) on conflict (id) do nothing`;
        const [c] = await sql<{ last: string }[]>`select last_mutation_id::text as last from sync.clients where id = ${r.clientId}`;
        return c ? Number(c.last) : null;
      });
      if (last === GONE) return accountGone(reply);
      if (last == null) return reply.code(409).send({ error: 'conflict', code: 'client_taken', message: 'That sync client belongs to another account: make a new one.' } satisfies ApiError);
      return { clientId: r.clientId, lastMutationId: last };
    });

    app.post('/v1/sync/push', async (req, reply): Promise<SyncPushResponse | void> => {
      const p = syncPushRequestSchema.safeParse(req.body ?? {});
      if (!p.success) {
        if ((req.body as { protocol?: unknown } | null)?.protocol !== undefined && (req.body as { protocol: unknown }).protocol !== SYNC_PROTOCOL) return upgrade(reply);
        return bad(reply, p.error.issues[0]?.message ?? 'Invalid push');
      }
      if (p.data.protocol !== SYNC_PROTOCOL) return upgrade(reply);
      const user = req.auth.claims.sub;
      const { clientId, baseSeq, mutations } = p.data;
      const device = await readUnit(db(), appActor(user, clientId), async (sql) => {
        const [c] = await sql<{ device_id: string }[]>`select device_id from sync.clients where id = ${clientId}`;
        return c?.device_id ?? null;
      });
      if (!device) return reply.code(409).send({ error: 'conflict', code: 'unregistered', message: 'Register this sync client first (POST /v1/sync/register).' } satisfies ApiError);
      const results: MutationResult[] = [];
      for (const m of mutations) {
        try {
          results.push(await runMutation(db(), user, { id: clientId, deviceId: device }, m, baseSeq, { commands: commandByName }));
        } catch (e) {
          if (e instanceof MutationGap) return reply.code(409).send({ error: 'gap', expected: e.expected });
          if (e instanceof UnknownClient) return reply.code(409).send({ error: 'conflict', code: 'unregistered', message: 'Register this sync client first.' } satisfies ApiError);
          throw e;
        }
      }
      return { results: results as SyncPushResponse['results'], lastMutationId: Math.max(...results.map((r) => r.id)) };
    });

    app.get<{ Querystring: { clientId?: string; cursor?: string; limit?: string } }>('/v1/sync/pull', async (req, reply): Promise<SyncPullResponse | void> => {
      const { clientId, cursor = '0', limit } = req.query;
      if (!clientId || !uuid.test(clientId)) return bad(reply, 'clientId must be the sync client id');
      if (!SEQ.test(cursor)) return bad(reply, 'cursor must be a change number');
      const max = limit === undefined ? SYNC_PULL_LIMIT : Number(limit);
      if (!Number.isInteger(max) || max < 1 || max > SYNC_PULL_LIMIT) return bad(reply, `limit must be 1 to ${SYNC_PULL_LIMIT}`);
      const user = req.auth.claims.sub;
      const page = await db().begin('isolation level repeatable read read only', async (sql) => {
        await sql`select sync.begin(${user}::uuid, 'app', ${clientId}, 'app', null, null, ${clientId}::uuid)`;
        if (!(await accountExists(sql, user))) return GONE;
        return pullPage(sql, user, clientId, Number(cursor), max);
      });
      if (page === GONE) return accountGone(reply);
      void db()
        .begin(async (sql) => {
          await sql`select sync.begin(${user}::uuid, 'app', ${clientId}, 'app', null, null, ${clientId}::uuid)`;
          await sql`update sync.clients set last_pull_at = now() where id = ${clientId}`;
        })
        .catch((e: unknown) => o.report?.(e));
      return page;
    });

    app.get<{ Querystring: { from?: string; table?: string; after?: string; s?: string } }>('/v1/sync/snapshot', async (req, reply): Promise<SyncSnapshotResponse | SyncSnapshotTableResponse | void> => {
      const { table } = req.query;
      let from: SyncSnapshotPlace = { table: SNAPSHOT_TABLES[0]!, after: null };
      if (req.query.from !== undefined) {
        const p = syncSnapshotPlaceSchema.safeParse(jsonOf(req.query.from));
        if (!p.success || !SNAPSHOT_TABLES.includes(p.data.table)) return bad(reply, 'from must be the place the last page gave');
        from = p.data;
      }
      if (table !== undefined && !SNAPSHOT_TABLES.includes(table)) return bad(reply, `No table called ${table}`);
      if (req.query.s !== undefined && !SEQ.test(req.query.s)) return bad(reply, 's must be a change number');
      let after: Record<string, unknown> | null = null;
      if (req.query.after) {
        try {
          after = JSON.parse(req.query.after) as Record<string, unknown>;
          if (!after || typeof after !== 'object' || Array.isArray(after)) throw new Error('not an object');
        } catch {
          return bad(reply, 'after must be the JSON key the last page gave');
        }
      }
      const user = req.auth.claims.sub;
      const page = await readUnit(db(), appActor(user), async (sql) => {
        if (!(await accountExists(sql, user))) return GONE;
        let s = req.query.s === undefined ? null : Number(req.query.s);
        if (s == null) {
          const [st] = await sql<{ seq: string }[]>`select seq::text as seq from sync.state where owner_id = ${user}`;
          s = Number(st?.seq ?? 0);
        }
        return table === undefined ? snapshotPage(sql, user, from, s, SYNC_SNAPSHOT_LIMIT) : snapshotTable(sql, user, table, after, s, SYNC_SNAPSHOT_LIMIT);
      });
      return page === GONE ? accountGone(reply) : page;
    });

    app.post('/v1/devices/push-token', async (req, reply) => {
      const p = pushTokenSchema.safeParse(req.body ?? {});
      if (!p.success) return bad(reply, p.error.issues[0]?.message ?? 'Invalid push token');
      const user = req.auth.claims.sub;
      const ok = await db().begin(async (sql) => {
        await sql`select sync.begin(${user}::uuid, 'app', ${user}, 'app', null, null, null)`;
        const [r] = await sql<{ ok: boolean }[]>`select app.claim_push_token(${p.data.deviceId}::uuid, ${p.data.token}) as ok`;
        return r!.ok;
      });
      if (!ok) return reply.code(404).send({ error: 'not_found', message: 'Register this device first (POST /v1/sync/register).' } satisfies ApiError);
      return reply.code(204).send();
    });
  };
