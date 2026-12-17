// A CommandStore over the throwaway Postgres (pg-harness.ts): the same SQL functions and tables
// the Supabase store uses, called through psql as the server role. For tests only.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { exerciseSchema, type Exercise } from '@swole/shared';
import type { As, Pg } from './pg-harness.js';
import {
  ACCESS_COLUMNS,
  CHANGE_COLUMNS,
  accessOf,
  changeOf,
  commitError,
  loadedOf,
  profileOf,
  type AccessRow,
  type ChangeRow,
  type CommandStore,
} from '../commands/store.js';

const root = join(import.meta.dirname, '../../../..');
/** Every migration, in order. */
export const MIGRATIONS = readdirSync(join(root, 'supabase/migrations'))
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(join(root, 'supabase/migrations', f), 'utf8'));

const server: As = { role: 'service_role' };
const lit = (v: string | null | undefined) => (v == null ? 'null' : `'${v.replace(/'/g, "''")}'`);
const q = (v: unknown) => `${lit(JSON.stringify(v))}::jsonb`;
const arr = (v: readonly string[]) => `array[${v.map(lit).join(',')}]::text[]`;

export const TEST_CATALOG: Exercise[] = [
  exerciseSchema.parse({
    id: 'cat-bench-press',
    name: 'Bench press',
    muscles: [
      { slug: 'chest', share: 0.7 },
      { slug: 'triceps', share: 0.3 },
    ],
    equipment: ['barbell', 'bench'],
    categories: ['strength', 'compound'],
    movementPattern: 'horizontal-press',
    metrics: ['load', 'reps'],
  }),
];

/** The Supabase store's queries, run through psql with the server role. */
export function pgCommandStore(pg: Pg, catalog: readonly Exercise[] = TEST_CATALOG): CommandStore {
  const one = <T>(sql: string) => pg.json<T>(sql, server);
  const rows = <T>(select: string) => one<T[]>(`select coalesce(json_agg(r), '[]') from (${select}) r;`);
  return {
    async load(user, entities, ids, withDeleted) {
      return loadedOf(one(`select public.command_load(${lit(user)}, ${arr(entities)}, ${ids ? arr(ids) : 'null'}, ${withDeleted});`));
    },
    async workouts(user, w) {
      return loadedOf(
        one(
          `select public.command_workouts(${lit(user)}, ${lit(w.before)}, ${lit(w.after)}, ${lit(w.exerciseId)}, ${lit(w.routineId)}, ${w.finishedOnly ?? false}, ${w.limit ?? 'null'});`,
        ),
      ) as never;
    },
    async catalog() {
      return catalog;
    },
    async profile(user) {
      const [privacy] = rows<{ s: unknown }>(`select public.social_settings_of(${lit(user)}) as s`);
      return profileOf(rows<never>(`select body_mass_kg, stature_m, sex, birth_date, units from public.profiles where id = ${lit(user)}`)[0] ?? null, privacy?.s);
    },
    async changes(user, c) {
      const before = c.before ? `and (created_at < ${lit(c.before.at)} or (created_at = ${lit(c.before.at)} and id < ${lit(c.before.id)}))` : '';
      return rows<ChangeRow>(
        `select ${CHANGE_COLUMNS} from public.agent_changes where user_id = ${lit(user)} ${before} ${c.clientId ? `and client_id = ${lit(c.clientId)}` : ''} order by created_at desc, id desc limit ${c.limit}`,
      ).map(changeOf);
    },
    async change(user, id) {
      const [r] = rows<ChangeRow>(`select ${CHANGE_COLUMNS} from public.agent_changes where user_id = ${lit(user)} and id = ${lit(id)}`);
      return r ? changeOf(r) : null;
    },
    async changeByKey(user, clientId, key) {
      const [r] = rows<ChangeRow>(
        `select ${CHANGE_COLUMNS} from public.agent_changes where user_id = ${lit(user)} and client_id is not distinct from ${lit(clientId)} and idempotency_key = ${lit(key)}`,
      );
      return r ? changeOf(r) : null;
    },
    async commit(p) {
      try {
        return one(`select public.command_commit(${q(p)});`);
      } catch (e) {
        const err = String((e as { stderr?: string }).stderr ?? e);
        const message = /ERROR:\s+(.*)/.exec(err)?.[1] ?? err;
        const detail = /DETAIL:\s+(.*)/.exec(err)?.[1];
        throw commitError(message, detail) ?? e;
      }
    },
    async access(user, clientId) {
      const [r] = rows<AccessRow>(`select ${ACCESS_COLUMNS} from public.agent_access where user_id = ${lit(user)} and client_id = ${lit(clientId)}`);
      return r ? accessOf(r) : null;
    },
    async accessList(user) {
      return rows<AccessRow>(`select ${ACCESS_COLUMNS} from public.agent_access where user_id = ${lit(user)} order by created_at`).map(accessOf);
    },
    async setAccess(user, a) {
      pg.sql(
        `insert into public.agent_access (user_id, client_id, client_name, scopes) values (${lit(user)}, ${lit(a.clientId)}, ${lit(a.clientName)}, ${arr(a.scopes)})
         on conflict (user_id, client_id) do update set client_name = excluded.client_name, scopes = excluded.scopes, updated_at = now();`,
        server,
      );
    },
    async removeAccess(user, clientId) {
      pg.sql(`delete from public.agent_access where user_id = ${lit(user)} and client_id = ${lit(clientId)};`, server);
    },
    async touchAccess(user, clientId, at) {
      pg.sql(`update public.agent_access set last_used_at = ${lit(at)} where user_id = ${lit(user)} and client_id = ${lit(clientId)};`, server);
    },
    async signal(user, event, payload) {
      pg.sql(`select public.live_signal(${lit(user)}, ${lit(event)}, ${q(payload)});`, server);
    },
  };
}

