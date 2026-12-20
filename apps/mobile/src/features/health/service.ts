/**
 * The phone's health store, picked by platform (Health Connect on Android, Apple Health on iOS), and
 * the runs that keep it in step (lifestyle 2.8 "When"): an import on every app foreground (what meets
 * S-1's "last night is there within seconds of opening", since phone makers' battery managers often
 * stop background jobs), a write-back after changes to what Swole writes, and the same from the
 * background task (background.ts). Nothing here writes a table: the importer and writer run commands.
 */
import { AppState, Platform } from 'react-native';
import Constants from 'expo-constants';
import { PUSH_BATCH_MS, type Engine } from '../../data/engine';
import { runImport } from './importer';
import { runWriteBack } from './writer';
import { createHealthConnect } from './healthConnect';
import { createHealthKit } from './healthKit';
import { readLink, saveLink } from './link';
import type { HealthStore } from './store';

let store: HealthStore | null | undefined;

/** This phone's health store, or null where there is none (the web). */
export function healthStore(): HealthStore | null {
  if (store === undefined)
    store = Platform.OS === 'android' ? createHealthConnect() : Platform.OS === 'ios' ? createHealthKit(String(Constants.expoConfig?.ios?.bundleIdentifier ?? '')) : null;
  return store;
}

/** The tables whose rows Swole writes back (a change to one starts a write-back). */
export const WRITE_TABLES = ['food_entries', 'food_entry_quick_values', 'water_entries', 'weigh_ins', 'sleep_sessions', 'sleep_segments'] as const;

/** Import, then write back. Never throws: a failure is kept on the link and in the run history. */
export async function syncHealth(engine: Engine, o: { background?: boolean } = {}): Promise<void> {
  const s = healthStore();
  if (!s || !readLink(engine)) return;
  try {
    await runImport(engine, s, o);
    await runWriteBack(engine, s);
  } catch (e) {
    const link = readLink(engine);
    if (link) saveLink(engine, { ...link, lastError: e instanceof Error ? e.message : String(e) });
  }
}

/**
 * While a user is signed in: an import now and on every foreground, and a write-back soon after a
 * change to what Swole writes (batched like pushes). Returns stop.
 */
export function startHealthSync(engine: Engine): () => void {
  const s = healthStore();
  if (!s) return () => {};
  let timer: ReturnType<typeof setTimeout> | null = null;
  void syncHealth(engine);
  const app = AppState.addEventListener('change', (st) => st === 'active' && void syncHealth(engine));
  const off = engine.subscribe(WRITE_TABLES, () => {
    if (!readLink(engine)?.writes.length) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void runWriteBack(engine, s).catch(() => undefined), PUSH_BATCH_MS);
  });
  return () => {
    if (timer) clearTimeout(timer);
    app.remove();
    off();
  };
}
