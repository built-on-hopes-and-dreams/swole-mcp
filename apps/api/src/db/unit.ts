// One unit of work (build spec §4): a postgres.js transaction that first calls `sync.begin`, which
// sets the owner, the actor and its scopes for RLS and the change log, transaction-locally (safe on
// the transaction pooler). A writing unit names its change set: sync.begin then locks the owner's
// counter row, so one owner's writers run one at a time.
import type { TransactionSql } from 'postgres';
import type { ActorKind, AgentScope } from '@swole/shared';
import type { Db } from './client.js';

export type Sql = TransactionSql;

/** Who a unit of work runs for, as the API verified it. */
export interface UnitActor {
  owner: string;
  kind: ActorKind;
  /** Sync client id (app), OAuth client id (agent) or job name (system). */
  id: string;
  /** "Claude", "Swole app": the name the change log keeps. */
  name: string;
  /** An agent's scopes; null for the app and the system, which RLS lets do everything. */
  scopes: readonly AgentScope[] | null;
  /** The sync client a push comes from (the live signal carries it). */
  clientId?: string | null;
}

/** Opens the unit: `sync.begin(owner, kind, actor id, actor name, scopes, change set, client)`. */
export async function begin(sql: Sql, a: UnitActor, changeSet: string | null): Promise<void> {
  await sql`select sync.begin(${a.owner}::uuid, ${a.kind}, ${a.id}, ${a.name}, ${a.scopes ? a.scopes.join(',') : null}, ${changeSet}::uuid, ${a.clientId ?? null}::uuid)`;
}

/** A writing unit (read committed): `changeSet` is the change set its writes are logged under. */
export function writeUnit<T>(db: Db, a: UnitActor, changeSet: string, fn: (sql: Sql) => Promise<T>): Promise<T> {
  return db.begin(async (sql) => {
    await begin(sql, a, changeSet);
    return fn(sql);
  }) as Promise<T>;
}

/** A reading unit: one snapshot (repeatable read, read only), no change set. */
export function readUnit<T>(db: Db, a: UnitActor, fn: (sql: Sql) => Promise<T>): Promise<T> {
  return db.begin('isolation level repeatable read read only', async (sql) => {
    await begin(sql, a, null);
    return fn(sql);
  }) as Promise<T>;
}

/** The user's own app, outside any sync client (profile reads, the agents page, social doors). */
export const appActor = (owner: string, clientId: string | null = null): UnitActor => ({ owner, kind: 'app', id: clientId ?? owner, name: 'app', scopes: null, clientId });
