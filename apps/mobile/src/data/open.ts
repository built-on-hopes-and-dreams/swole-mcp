/**
 * Opens a signed-in user's data (build spec §6.1, §12.4): the device catalogue `catalog.db` (made from
 * the bundled release and the food pack on first launch) attached to the user's `user-<id>.rel.db`, both brought to this
 * build's layout, and the engine over them.
 */
import { AppState } from 'react-native';
import { onlineManager } from '@tanstack/react-query';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { defaultDatabaseDirectory, openDatabaseSync } from 'expo-sqlite';
import { bundledExerciseRelease, deviceId, prepareCatalog, type BundledExercises, type BundledVectors } from './catalog';
import { createEngine, type Engine } from './engine';
import { engineRegistry } from './inUse';
import { foodPackPath } from './foodPack';
import { prepareUserDb } from './schema';
import { appPlatform, appVersion } from '../lib/appInfo';
import { apiTransport } from './transport';

/** The exercise catalogue and its meaning-search vectors as this build bundles them (scripts/catalog). */
function bundled() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const base = require('../features/exercises/catalog-snapshot.json') as BundledExercises;
  const vectors = require('../features/exercises/catalog-vectors.json') as BundledVectors;
  /* eslint-enable @typescript-eslint/no-require-imports */
  return [bundledExerciseRelease(base, vectors.version === base.version ? vectors : null)];
}

/** The users' files open now, by user id: a deleted account's are closed before they are deleted. */
const opened = new Map<string, { closeSync(): void }>();

/** Accounts whose files are open (deleteForgotten leaves those). */
export const openAccounts = (): ReadonlySet<string> => new Set(opened.keys());

/** Closes a user's file (only once nothing will touch the engine again: the account was deleted). */
export function closeUserData(userId: string): void {
  opened.get(userId)?.closeSync();
  opened.delete(userId);
}

/**
 * Engines in use now (UserScope while signed in, a background run while it runs): a second opener of
 * the same user's file gets the engine already open (data/inUse.ts).
 */
const inUse = engineRegistry({ open: (userId) => openUserData(userId), close: closeUserData });
export const holdEngine = inUse.hold;
export const withUserData = inUse.withEngine;
/** The signed-in user's engine, held from the moment it is taken (UserScope): see engineRegistry.take. */
export const takeUserData = inUse.take;

function openUserData(userId: string): Engine {
  const sql = openDatabaseSync(`user-${userId}.rel.db`);
  opened.set(userId, sql);
  sql.execSync('PRAGMA journal_mode = WAL');
  const dir = String(defaultDatabaseDirectory).replace(/^file:\/\//, '');
  sql.execSync(`ATTACH DATABASE '${`${dir}/catalog.db`.replace(/'/g, "''")}' AS cat`);
  prepareUserDb(sql);
  prepareCatalog(sql, bundled, [{ path: foodPackPath() }]);
  return createEngine({
    sql,
    owner: userId,
    transport: apiTransport,
    device: {
      id: deviceId(sql, Crypto.randomUUID),
      platform: appPlatform(),
      name: String(Constants.deviceName ?? ''),
      appVersion: appVersion(),
    },
    uuid: Crypto.randomUUID,
  });
}

/** A failed sync is tried again after this long, doubling up to the cap (ADR 0008's backoff). */
const backoffMs = (attempt: number) => Math.min(15 * 60_000, 5_000 * 2 ** Math.max(0, attempt - 1));

/**
 * Keeps the user's data syncing while they are signed in: at once, whenever the app comes to the
 * front or the network comes back, and again with backoff after a failure the server caused. A
 * local command kicks a push itself; the live signal pulls (UserScope). Returns stop.
 */
export function startSync(engine: Engine): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;
  let stopped = false;
  const run = async () => {
    if (timer) clearTimeout(timer);
    timer = null;
    await engine.sync();
    const s = engine.status();
    if (stopped) return;
    if (s.lastError && !s.upgradeRequired && onlineManager.isOnline()) timer = setTimeout(() => void run(), backoffMs(++attempt));
    else attempt = 0;
  };
  const app = AppState.addEventListener('change', (s) => s === 'active' && void run());
  const net = onlineManager.subscribe((online) => online && void run());
  void run();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    app.remove();
    net();
    engine.stop();
  };
}
