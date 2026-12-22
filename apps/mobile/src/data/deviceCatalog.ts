/**
 * The device catalogue `catalog.db` made this build's (ADR 0058): once per catalogue layout, at
 * launch, before anyone needs it. A fresh catalogue is seconds of work on a phone (the bundled
 * exercise release and the food pack copied in, three search indexes built), so it runs on a
 * connection of its own with expo-sqlite's async API: SQLite works on the module's thread and the JS
 * thread only builds the next batch (catalog.ts, prepareCatalogAsync). Each step commits apart, so a
 * launch killed halfway goes on where it stopped. Users' files open only once it is done
 * (data/userData.ts waits for `ready`), and the screens waiting say how far it is.
 *
 * A failure is not kept: `ready` rejects with it, and the next call starts again (from the last
 * step done).
 */
import { CATALOG_FILE } from './userFiles';
import { prepareCatalogAsync, type BundledRelease, type CatalogPack } from './catalog';
import { finallyBothAsync } from './cleanup';
import type { SqliteFiles } from './sqlite';

export interface CatalogProgress {
  done: number;
  total: number;
}

export interface DeviceCatalog {
  /** Resolves once the catalogue is this build's; the first call (or the first after a failure) starts the work. */
  ready(): Promise<void>;
  /** How far the work is while it runs; null when nothing is running. */
  progress(): CatalogProgress | null;
  subscribe(fn: () => void): () => void;
}

export function createDeviceCatalog(deps: {
  files: SqliteFiles;
  /** The bundled releases (read only when the catalogue has to be made; their rows made a slice at a time). */
  bundled: () => readonly BundledRelease[];
  /** The bundled packs' files (made available only when the catalogue has to be made). */
  packs: () => Promise<readonly CatalogPack[]>;
}): DeviceCatalog {
  let made = false;
  let running: Promise<void> | null = null;
  let progress: CatalogProgress | null = null;
  const listeners = new Set<() => void>();
  const tell = (p: CatalogProgress | null) => {
    progress = p;
    listeners.forEach((fn) => fn());
  };

  const make = async () => {
    // Its own connection: a plain open of ':memory:' would share the one any other plain open has.
    const db = await deps.files.openAsync(':memory:', { useNewConnection: true });
    // A close that fails after a failed step must not hide why the step failed: both are thrown.
    await finallyBothAsync(
      async () => {
        await db.execAsync(`ATTACH DATABASE '${`${deps.files.directory}/${CATALOG_FILE}`.replace(/'/g, "''")}' AS cat`);
        await prepareCatalogAsync(db, deps.bundled, deps.packs, { progress: (p) => tell({ done: p.done, total: p.total }) });
      },
      () => db.closeAsync(),
      "Making the device catalogue failed, and closing its connection failed too",
    );
  };

  return {
    ready() {
      if (made) return Promise.resolve();
      running ??= make().then(
        () => {
          made = true;
          running = null;
          tell(null);
        },
        (e: unknown) => {
          running = null;
          tell(null);
          throw e;
        },
      );
      return running;
    },
    progress: () => progress,
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}
