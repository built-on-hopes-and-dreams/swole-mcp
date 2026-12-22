/**
 * How a phone's data is put together (ADR 0058): the device catalogue, made once per layout, and the
 * user data host, whose every open waits for the catalogue and then opens the user's files. data/open.ts
 * builds it over expo-sqlite; tests build it over test/fake-expo-sqlite.ts, so they run this same path.
 */
import type { BundledRelease, CatalogPack } from './catalog';
import { createDeviceCatalog } from './deviceCatalog';
import type { Engine } from './engine';
import type { ForgottenAccounts } from './forgottenAccounts';
import type { SqlDb, SqliteFiles } from './sqlite';
import { createUserDataHost } from './userData';
import { openUserFiles, userFileNames, type KvStore } from './userFiles';

export function createPhoneData(deps: {
  files: SqliteFiles;
  kv: (name: string) => KvStore;
  engine: (sql: SqlDb, userId: string) => Engine;
  bundled: () => readonly BundledRelease[];
  packs: () => Promise<readonly CatalogPack[]>;
  forgotten: ForgottenAccounts;
  defer?: (fn: () => void) => void;
}) {
  const { files } = deps;
  const deviceCatalog = createDeviceCatalog({ files, bundled: deps.bundled, packs: deps.packs });
  const userData = createUserDataHost({
    open: async (userId) => {
      await deviceCatalog.ready();
      return openUserFiles(userId, { files, kv: deps.kv, engine: deps.engine });
    },
    forgotten: deps.forgotten,
    deleteFiles: async (userId) => {
      for (const name of Object.values(userFileNames(userId))) if (await files.exists(name)) files.deleteSync(name);
    },
    defer: deps.defer,
  });
  return { deviceCatalog, userData };
}
