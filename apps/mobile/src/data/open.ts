/**
 * The phone's wiring of a signed-in user's data (ADR 0058, build spec §6.1, §12.4): the device
 * catalogue `catalog.db`, made at launch from the bundled release and the food pack
 * (data/deviceCatalog.ts), and the user data host that alone opens and closes each user's
 * `user-<id>.rel.db` with the catalogue attached, the engine over it and the query cache's file
 * (data/userData.ts, data/userFiles.ts). Screens and the background task take leases from `userData`;
 * nothing else opens these files.
 */
import { AppState } from 'react-native';
import { onlineManager } from '@tanstack/react-query';
import { onReconnect } from '../lib/connection';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { defaultDatabaseDirectory, deleteDatabaseSync, openDatabaseAsync, openDatabaseSync } from 'expo-sqlite';
import { SQLiteStorage } from 'expo-sqlite/kv-store';
import RNBlobUtil from 'react-native-blob-util';
import { signOut, useSession } from '../auth/session';
import { bundledExercises, deviceId, type BundledExercises, type BundledVectors } from './catalog';
import { createEngine, type Engine } from './engine';
import { forgottenAccounts } from './forget';
import { loadFoodPack } from './foodPack';
import type { SqliteFiles } from './sqlite';
import { createPhoneData } from './phoneData';
import { deleteDeletedAtLaunch, followSignedInUser } from './userData';
import { appPlatform, appVersion } from '../lib/appInfo';
import { apiTransport } from './transport';

/** The exercise catalogue and its meaning-search vectors as this build bundles them (scripts/catalog); their rows are made a slice at a time. */
function bundled() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const base = require('../features/exercises/catalog-snapshot.json') as BundledExercises;
  const vectors = require('../features/exercises/catalog-vectors.json') as BundledVectors;
  /* eslint-enable @typescript-eslint/no-require-imports */
  return [bundledExercises(base, vectors.version === base.version ? vectors : null)];
}

const directory = String(defaultDatabaseDirectory).replace(/^file:\/\//, '');

/** expo-sqlite's files in the app's database directory. */
const files: SqliteFiles = {
  directory,
  openSync: (name, o) => openDatabaseSync(name, o),
  openAsync: (name, o) => openDatabaseAsync(name, o),
  exists: (name) => RNBlobUtil.fs.exists(`${directory}/${name}`),
  deleteSync: (name) => deleteDatabaseSync(name),
};

/**
 * The device catalogue (the root layout starts it at launch; a user's data opens only after it) and
 * the one owner of every user's files (data/userData.ts).
 */
export const { deviceCatalog, userData } = createPhoneData({
  files,
  kv: (name) => new SQLiteStorage(name),
  engine: (sql, owner) =>
    createEngine({
      sql,
      owner,
      transport: apiTransport,
      device: { id: deviceId(sql, Crypto.randomUUID), platform: appPlatform(), name: String(Constants.deviceName ?? ''), appVersion: appVersion() },
      uuid: Crypto.randomUUID,
    }),
  bundled,
  packs: async () => [{ path: await loadFoodPack(), domain: 'foods' }],
  forgotten: forgottenAccounts,
});

// Sign-out or another account: the one before's data closes at once (screens and background halted
// first). An account signing in that the server had said was gone: its old files go, then it opens anew.
followSignedInUser(useSession, userData);

/**
 * At launch (root layout): a deleted account still signed in is signed out, and the files left of
 * deleted accounts go (data/userData.ts `deleteDeletedAtLaunch`).
 */
export const deleteDeletedAccounts = () =>
  deleteDeletedAtLaunch({ signedIn: useSession.getState().user?.id ?? null, forgotten: forgottenAccounts, signOut, host: userData });

/** A failed sync is tried again after this long, doubling up to the cap (ADR 0008's backoff). */
const backoffMs = (attempt: number) => Math.min(15 * 60_000, 5_000 * 2 ** Math.max(0, attempt - 1));

/**
 * Keeps the user's data syncing while their screens are up: at once, whenever the app comes to the
 * front or the connection is a new one, and again with backoff after a failure the server caused. A local
 * command kicks a push itself; the live signal pulls (user/scopeStores.ts). Returns stop, which ends
 * these triggers; the host ends the engine's server calls when the user's data must close, and stops
 * the engine before it closes the file.
 */
export function startSync(engine: Engine): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;
  let stopped = false;
  const run = async (sync = engine.sync) => {
    if (timer) clearTimeout(timer);
    timer = null;
    await sync();
    // Stopped meanwhile: the engine may be stopped too, and nothing is to be planned.
    if (stopped) return;
    const s = engine.status();
    if (s.lastError && !s.upgradeRequired && onlineManager.isOnline()) timer = setTimeout(() => void run(), backoffMs(++attempt));
    else attempt = 0;
  };
  const app = AppState.addEventListener('change', (s) => s === 'active' && void run());
  const net = onReconnect(() => {
    attempt = 0;
    void run(engine.reconnected);
  });
  void run();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    app.remove();
    net();
  };
}
