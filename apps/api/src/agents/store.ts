// What each agent may do for a user (app.access_grants with its scopes, ADR 0026): written by the
// user's own app (the consent page, Connected agents), read for every agent call through
// app.principal_of. Postgres through the API's role, under RLS.
import { AGENT_SCOPES, SCOPE_LABELS, type AgentScope } from '@swole/shared';
import type { Db } from '../db/client.js';
import { appActor, begin, readUnit, type Sql } from '../db/unit.js';

export interface AgentAccess {
  clientId: string;
  clientName: string;
  scopes: AgentScope[];
  createdAt: string;
  lastUsedAt: string | null;
}

export interface AccessStore {
  /** The agent's grant as its own calls see it (name and scopes), or null when it has none. */
  access(user: string, clientId: string): Promise<Pick<AgentAccess, 'clientId' | 'clientName' | 'scopes'> | null>;
  accessList(user: string): Promise<AgentAccess[]>;
  /** Grants `scopes` (read is always included). Throws `ScopeRequiresError` when one lacks the scope it requires. */
  setAccess(user: string, a: { clientId: string; clientName: string; scopes: readonly AgentScope[] }): Promise<void>;
  removeAccess(user: string, clientId: string): Promise<void>;
  touchAccess(user: string, clientId: string): Promise<void>;
}

const known = (s: string): s is AgentScope => (AGENT_SCOPES as readonly string[]).includes(s);

/** The scopes picked include one without the scope it requires (the database's rule, app.agent_scopes.requires). */
export class ScopeRequiresError extends Error {
  readonly scope: AgentScope;
  readonly requires: AgentScope;
  constructor(scope: AgentScope, requires: AgentScope) {
    super(`${SCOPE_LABELS[scope].label} needs ${SCOPE_LABELS[requires].label} too.`);
    this.scope = scope;
    this.requires = requires;
  }
}

function scopeRequires(e: unknown): ScopeRequiresError | null {
  const pg = e as { code?: string; constraint_name?: string; detail?: string };
  if (pg?.code !== '23514' || pg.constraint_name !== 'access_grant_scopes__scope_id__requires') return null;
  const [scope, requires] = (pg.detail ?? '').split(' ');
  return scope && requires && known(scope) && known(requires) ? new ScopeRequiresError(scope, requires) : null;
}

/** Grants are not change-logged (server-owned): the app's own unit, with no change set. */
const asApp = <T>(db: Db, user: string, fn: (sql: Sql) => Promise<T>) =>
  db.begin(async (sql) => {
    await begin(sql, appActor(user), null);
    return fn(sql);
  }) as Promise<T>;

export const pgAccessStore = (db: () => Db): AccessStore => ({
  async access(user, clientId) {
    const [r] = await db()<{ display_name: string; scopes: string }[]>`select display_name, scopes from app.principal_of(${user}::uuid, ${clientId})`;
    return r ? { clientId, clientName: r.display_name, scopes: r.scopes.split(',').filter(known) } : null;
  },
  async accessList(user) {
    return readUnit(db(), appActor(user), async (sql) => {
      const rows = await sql<{ principal_id: string; display_name: string; scopes: string[] | null; created_at: Date; last_used_at: Date | null }[]>`
        select g.principal_id, g.display_name, g.created_at, g.last_used_at,
               (select array_agg(s.scope_id order by s.scope_id) from app.access_grant_scopes s
                where s.owner_id = g.owner_id and s.principal_kind = g.principal_kind and s.principal_id = g.principal_id) as scopes
        from app.access_grants g where g.owner_id = ${user} and g.principal_kind = 'agent' order by g.created_at`;
      return rows.map((r) => ({
        clientId: r.principal_id,
        clientName: r.display_name,
        scopes: (r.scopes ?? []).filter(known),
        createdAt: r.created_at.toISOString(),
        lastUsedAt: r.last_used_at?.toISOString() ?? null,
      }));
    });
  },
  async setAccess(user, a) {
    const scopes = [...new Set<AgentScope>(['read', ...a.scopes])];
    await asApp(db(), user, async (sql) => {
      await sql`
        insert into app.access_grants (owner_id, principal_kind, principal_id, display_name) values (${user}, 'agent', ${a.clientId}, ${a.clientName.slice(0, 80)})
        on conflict (owner_id, principal_kind, principal_id) do update set display_name = excluded.display_name, updated_at = now()`;
      await sql`delete from app.access_grant_scopes where owner_id = ${user} and principal_kind = 'agent' and principal_id = ${a.clientId} and scope_id <> all(${scopes}::text[])`;
      await sql`
        insert into app.access_grant_scopes (owner_id, principal_kind, principal_id, scope_id)
        select ${user}, 'agent', ${a.clientId}, unnest(${scopes}::text[]) on conflict do nothing`;
    }).catch((e: unknown) => {
      throw scopeRequires(e) ?? e;
    });
  },
  async removeAccess(user, clientId) {
    await asApp(db(), user, (sql) => sql`delete from app.access_grants where owner_id = ${user} and principal_kind = 'agent' and principal_id = ${clientId}`);
  },
  async touchAccess(user, clientId) {
    await db()`select app.touch_access_grant(${user}::uuid, ${clientId})`;
  },
});
