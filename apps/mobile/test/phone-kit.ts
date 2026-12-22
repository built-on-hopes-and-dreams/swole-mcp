// A phone's data put together as data/open.ts does (data/phoneData.ts), over the fake expo-sqlite:
// the device catalogue made with the async steps, the user data host, the real user file opener, and
// an engine that is offline unless a test answers. What the fake logs (opens, closes, deletes) is
// what the app did to its files.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bundledRelease, type CatalogPack, type CatalogRelease } from '../src/data/catalog';
import type { Engine, SyncTransport } from '../src/data/engine';
import { createPhoneData } from '../src/data/phoneData';
import { fakeExpoSqlite, fakeKvStore } from './fake-expo-sqlite';
import { offlineEngine } from './node-sqlite';

export function phoneKit(o: { catalog?: readonly CatalogRelease[]; packs?: readonly CatalogPack[]; transport?: Partial<SyncTransport>; defer?: (fn: () => void) => void } = {}) {
  const files = fakeExpoSqlite(mkdtempSync(join(tmpdir(), 'swole-phone-')));
  const forgotten = new Set<string>();
  /** Every engine made; each stop is logged with the fake's opens and closes, so order shows. */
  const engines: Engine[] = [];
  let packsAsked = 0;
  /** Makes the next engine stop fail with this, after it has stopped (engine.stop's own contract). */
  let stopFails: unknown = null;
  const phone = createPhoneData({
    files,
    kv: (name) => fakeKvStore(files, name),
    engine: (sql, owner) => {
      const e = offlineEngine(sql, owner, { transport: o.transport });
      const stop = e.stop.bind(e);
      e.stop = async () => {
        files.log.push(`stop engine ${engines.indexOf(e)}`);
        await stop();
        files.log.push(`engine ${engines.indexOf(e)} stopped`);
        if (stopFails) {
          const f = stopFails;
          stopFails = null;
          throw f;
        }
      };
      engines.push(e);
      return e;
    },
    bundled: () => (o.catalog ?? []).map(bundledRelease),
    packs: async () => {
      packsAsked++;
      return o.packs ?? [];
    },
    forgotten: { list: () => [...forgotten], remove: (id) => void forgotten.delete(id) },
    defer: o.defer,
  });
  return {
    ...phone,
    files,
    forgotten,
    engines,
    packsAsked: () => packsAsked,
    failNextStop: (e: unknown) => void (stopFails = e),
  };
}

/** Lets the host's deferred close (a turn later) and the fake's async calls run. */
export const settle = async (turns = 5) => {
  for (let i = 0; i < turns; i++) await new Promise((r) => setTimeout(r, 0));
};
