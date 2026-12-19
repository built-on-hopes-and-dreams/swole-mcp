// Phones against the real server for the engine tests: the API (its runner, sync endpoints and
// catalogue) on the harness Postgres (apps/api/src/db/pg-harness.ts), each phone a Node SQLite file
// with its own device catalogue attached, talking to the API through Fastify's inject. Agents call the
// runner as MCP does. Tests skip without Postgres binaries (PG_BIN).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { AGENT_SCOPES, commandByName, type AgentScope, type CatalogDomain, type Rec } from '@swole/shared';
import { buildApp } from '../../api/src/app.ts';
import { runCommand, type Principal } from '../../api/src/commands/runner.ts';
import { PG_BIN } from '../../api/src/db/pg-harness.ts';
import { startKit, type Kit } from '../../api/src/db/test-kit.ts';
import { bundledExerciseRelease, deviceId, prepareCatalog, type BundledExercises, type CatalogRelease } from '../src/data/catalog';
import { createEngine, type Engine, type SyncTransport } from '../src/data/engine';
import { MIRROR_TABLES } from '../src/data/mirror.gen';
import { completeRow } from '../src/data/rows';
import { prepareUserDb } from '../src/data/schema';
import type { SqlDb } from '../src/data/sqlite';
import { nodeSqlite } from './node-sqlite';

const FOOD_PACK = join(import.meta.dirname, '../assets/foods/food-pack.db');

export { PG_BIN };

/** A transport failure as the app's API client throws one. */
class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string,
  ) {
    super(message);
  }
}

export interface Phone {
  engine: Engine;
  sql: SqlDb;
  /**
   * Makes the next transport calls fail: 'drop' loses the answer after the server acted; 'offline' never
   * reaches it; 'error' answers 503 without acting. `only` limits it to one endpoint ('push', 'pull'…).
   */
  fail(mode: 'drop' | 'offline' | 'error' | null, times?: number, only?: string): void;
  calls: string[];
  /** Runs before each transport call (its method and path), awaited: a step taken while a sync is under way. */
  before: ((call: string) => Promise<void> | void) | null;
}

export interface SyncKit {
  kit: Kit;
  /** A new phone (a fresh local database and device catalogue) for a user; `bundle` is its bundled catalogue (default: a few exercises at the server's release). */
  phone(user: string, o?: { bundle?: CatalogRelease[] }): Promise<Phone>;
  /** An agent's command, through the runner as MCP calls it (an idempotency key added for writes). */
  agent(user: string, name: string, input: Rec, scopes?: readonly AgentScope[]): Promise<{ ok: boolean; output?: unknown; body?: unknown }>;
  /** The server's rows of a table for a user (as Postgres reports them). */
  serverRows(user: string, table: string): Rec[];
  /** Every mirrored table's rows on the server, normalized as the mirror stores them (to compare with `mirrorState`). */
  serverState(user: string): Record<string, string[]>;
  stop(): Promise<void>;
}

const SMALL_CATALOG = ['cat-bench-press-powerlifting', 'cat-barbell-full-squat', 'cat-barbell-deadlift', 'cat-band-assisted-pull-up', 'cat-running-treadmill'];

export async function startSyncKit(users: string[]): Promise<SyncKit> {
  const kit = await startKit(users);
  const app = buildApp({ verifyToken: kit.verify, db: () => kit.db });
  const dir = mkdtempSync(join(tmpdir(), 'swole-phone-'));
  const release = Number(kit.pg.sql(`select coalesce(max(rev), 0) from app.catalog_releases where domain = 'exercises';`));
  // A small bundle at the server's release: enough exercises for the tests without loading the whole catalogue per phone.
  const { loadSmallCatalog } = await smallCatalog(kit, release);

  const http = async (token: string, method: 'GET' | 'POST', url: string, body?: unknown): Promise<unknown> => {
    const r = await app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(body ? { payload: body as object } : {}) });
    const json = r.body ? (JSON.parse(r.body) as Record<string, unknown>) : null;
    if (r.statusCode >= 400) throw new HttpError(r.statusCode, (json?.code ?? json?.error) as string | undefined, String(json?.message ?? r.statusCode));
    return json;
  };

  return {
    kit,
    async phone(user, o = {}) {
      const token = await kit.token(user);
      const sql = nodeSqlite(join(dir, `user-${randomUUID()}.rel.db`));
      sql.execSync(`ATTACH DATABASE '${join(dir, `catalog-${randomUUID()}.db`)}' AS cat`);
      prepareUserDb(sql);
      // The food pack the app bundles: the server's food release is the pack's, so nothing is downloaded.
      prepareCatalog(sql, () => o.bundle ?? [loadSmallCatalog()], [{ path: FOOD_PACK }]);
      let mode: 'drop' | 'offline' | 'error' | null = null;
      let left = 0;
      let only: string | undefined;
      const calls: string[] = [];
      const phone: Phone = {
        engine: null as unknown as Engine,
        sql,
        calls,
        before: null,
        fail(m, times = 1, path) {
          mode = m;
          left = m ? times : 0;
          only = path;
        },
      };
      const call = async (method: 'GET' | 'POST', url: string, body?: unknown) => {
        calls.push(`${method} ${url.split('?')[0]}`);
        await phone.before?.(`${method} ${url.split('?')[0]}`);
        const m = left > 0 && (!only || url.includes(`/${only}`)) ? mode : null;
        if (m) left--;
        if (m === 'offline') throw new HttpError(0, undefined, 'offline');
        if (m === 'error') throw new HttpError(503, undefined, 'unavailable');
        const out = await http(token, method, url, body);
        if (m === 'drop') throw new HttpError(0, undefined, 'connection lost');
        return out;
      };
      const transport: SyncTransport = {
        register: (b) => call('POST', '/v1/sync/register', b) as never,
        push: (b) => call('POST', '/v1/sync/push', b) as never,
        pull: (q) => call('GET', `/v1/sync/pull?clientId=${q.clientId}&cursor=${q.cursor}`) as never,
        snapshot: (q) =>
          call('GET', `/v1/sync/snapshot?table=${q.table}${q.after ? `&after=${encodeURIComponent(JSON.stringify(q.after))}` : ''}${q.s != null ? `&s=${q.s}` : ''}`) as never,
        catalog: (d: CatalogDomain, since) => call('GET', `/v1/catalog/${d}?since=${since}`) as never,
        command: (name, input) => call('POST', `/v1/commands/${name}`, input),
      };
      const engine = createEngine({
        sql,
        owner: user,
        transport,
        device: { id: deviceId(sql, randomUUID), platform: 'android', name: 'Test phone', appVersion: '1.0.0' },
        uuid: randomUUID,
        setTimeout: () => null,
        clearTimeout: () => {},
        log: () => {},
      });
      phone.engine = engine;
      return phone;
    },
    async agent(user, name, input, scopes = AGENT_SCOPES) {
      const def = commandByName(name)!;
      const principal: Principal = { userId: user, kind: 'agent', clientId: 'claude', name: 'Claude', scopes };
      const keyed = !def.annotations.readOnlyHint && !('idempotencyKey' in input) ? { ...input, idempotencyKey: randomUUID() } : input;
      const r = await runCommand(kit.db, def, principal, keyed);
      return r.ok ? { ok: true, output: r.output } : { ok: false, body: r.body };
    },
    serverRows(user, table) {
      const out = kit.pg.sql(`select coalesce(json_agg(t), '[]') from app."${table}" t where owner_id = '${user}';`);
      return JSON.parse(out) as Rec[];
    },
    serverState(user) {
      const all = JSON.parse(
        kit.pg.sql(
          `select json_object_agg(name, rows) from (${MIRROR_TABLES.map((t) => `select '${t}' as name, (select coalesce(json_agg(t), '[]') from app."${t}" t where owner_id = '${user}') as rows`).join(' union all ')}) x;`,
        ),
      ) as Record<string, Rec[]>;
      return Object.fromEntries(MIRROR_TABLES.map((t) => [t, normalized(t, all[t]!)]));
    },
    async stop() {
      await app.close();
      await kit.stop();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

const normalized = (t: string, rows: Rec[]) => rows.map((r) => JSON.stringify(completeRow(t, r))).sort();

/** Every mirrored table's rows on a phone, normalized (to compare with `serverState`). */
export function mirrorState(p: Phone): Record<string, string[]> {
  return Object.fromEntries(MIRROR_TABLES.map((t) => [t, normalized(t, p.sql.getAllSync<Rec>(`SELECT * FROM "${t}"`))]));
}

/** The server's catalogue rows of a few exercises, as a bundled release. */
async function smallCatalog(kit: Kit, rev: number) {
  const pick = SMALL_CATALOG.map((id) => `'${id}'`).join(', ');
  const rows = (t: string, key: string) =>
    JSON.parse(kit.pg.sql(`select coalesce(json_agg(t), '[]') from app."${t}" t where owner_id = '00000000-0000-0000-0000-0000000000ca' and ${key} in (${pick});`)) as Rec[];
  const tables: Record<string, Rec[]> = {
    exercises: rows('exercises', 'id').map((r) => ({ ...r, archived_at: r.archived_at ? new Date(String(r.archived_at)).toISOString() : null, updated_at: r.updated_at ? new Date(String(r.updated_at)).toISOString() : null })),
  };
  for (const t of ['exercise_aliases', 'exercise_muscles', 'exercise_category_links', 'exercise_equipment', 'exercise_metrics', 'exercise_set_types']) tables[t] = rows(t, 'exercise_id');
  tables.exercise_search_vectors = [];
  return { loadSmallCatalog: (): CatalogRelease => ({ domain: 'exercises', rev, since: 0, tables }) };
}

export { bundledExerciseRelease, type BundledExercises };
