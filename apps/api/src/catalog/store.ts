// Catalogue releases from the database (ADR 0051): the domain's parents whose catalog_rev is past
// `since`, every child row of those parents, and the newest release. Catalogue rows are readable by
// swole_api without an owner (their RLS read policy names the catalogue account).
import { CATALOG_TABLES, CATALOGUE_ACCOUNT, type CatalogDomain, type CatalogReleaseBody } from '@swole/shared';
import type { Db } from '../db/client.js';
import { toWire } from '../db/wire.js';

export interface CatalogStore {
  release(userId: string, domain: CatalogDomain, since: number): Promise<CatalogReleaseBody>;
}

export const pgCatalogStore = (db: () => Db): CatalogStore => ({
  async release(userId, domain, since) {
    const { parent, key, children } = CATALOG_TABLES[domain];
    return db().begin('isolation level repeatable read read only', async (tx) => {
      await tx`select sync.begin(${userId}::uuid, 'app', ${userId}, 'app', null, null, null)`;
      const [{ rev }] = await tx<{ rev: number }[]>`select coalesce(max(rev), 0)::int as rev from app.catalog_releases where domain = ${domain}`;
      const parents = await tx<{ r: Record<string, unknown> }[]>`
        select to_jsonb(p) as r from ${tx('app.' + parent)} p
        where p.owner_id = ${CATALOGUE_ACCOUNT} and p.catalog_rev > ${since} order by p.id`;
      const ids = parents.map((p) => String(p.r.id));
      const tables: Record<string, unknown[]> = { [parent]: parents.map((p) => toWire(parent, p.r)) };
      for (const child of children) {
        const rows = ids.length
          ? await tx<{ r: Record<string, unknown> }[]>`
              select to_jsonb(c) as r from ${tx('app.' + child)} c
              where c.owner_id = ${CATALOGUE_ACCOUNT} and ${tx(key)} = any(${ids}::text[]) order by 1`
          : [];
        tables[child] = rows.map((c) => toWire(child, c.r));
      }
      return { domain, rev, since, tables } as CatalogReleaseBody;
    });
  },
});
