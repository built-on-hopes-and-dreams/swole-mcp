/**
 * The per-user stores and services over a user's open files (ADR 0058): made by UserScopeProvider once
 * its lease from the user data host is ready, and disposed before that lease ends. The files outlive
 * a scope (a remount makes a new scope over the same open files), so a scope takes back everything it
 * registered on the engine and every timer it started, and writes what was typed before it goes.
 */
import { AccessibilityInfo, AppState } from 'react-native';
import { QueryClient } from '@tanstack/react-query';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import type { Where } from '@swole/shared';
import { startSync } from '../data/open';
import type { KvStore, UserFiles } from '../data/userFiles';
import { createLive } from '../data/live';
import { createLiveMarks, rootKey, rootOf } from '../data/marks';
import { createServerViews } from '../features/live/serverViews';
import { appForeground, supabaseLiveTransport } from '../data/liveSupabase';
import { supabase } from '../auth/supabase';
import { createActiveWorkoutStore } from '../features/workout/active';
import { LIBRARY_TABLES, createExerciseLibrary } from '../features/exercises/library';
import { WORKOUT_TABLES } from '../features/workout/read';
import { createTemplateStore } from '../features/templates/templates';
import { createLiveRecords } from '../features/performance/live';
import { createRoutineStore } from '../features/routines/routines';
import { createShareStore } from '../features/social/shares';
import { startPhotoQueue } from '../features/photos/service';
import { startHealthSync } from '../features/health/service';
import { registerBackgroundTask } from '../features/background/task';
import { endLifestyleSession } from '../features/lifestyle/session';
import { postAnswerNotices } from '../features/sync/answerNotices';
import { notices } from '../ui/notice/notices';
import type { UserScope } from './UserScope';
import type { ScopeParts } from './useLeasedScope';

const MAX_CACHE_AGE = 1000 * 60 * 60 * 24 * 30; // 30 days of offline-ready data

export interface UserScopeParts extends ScopeParts {
  scope: UserScope;
  /** The query cache's persister, over the scope's own view of the cache file. */
  persister: ReturnType<typeof createAsyncStoragePersister>;
  maxCacheAge: number;
  /** Starts syncing, the live channel, the photo queue, health sync and the background task's registration. Returns stop. */
  start(): () => void;
  /** Takes back the engine listeners and timers, writes what was typed, and waits for the cache's writes in flight. */
  dispose(): Promise<void>;
}

export function createUserScope(files: UserFiles): UserScopeParts {
  const { userId, engine } = files;
  const cache = scopedCache(files.storage);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { gcTime: MAX_CACHE_AGE, staleTime: 30_000, retry: 2 } },
  });
  const persister = createAsyncStoragePersister({ storage: cache, key: 'query-cache' });
  const marks = createLiveMarks({
    versionOf: (root, id) => {
      const [r] = engine.read(root, rootKey(root, id) as Where, [], 1);
      return r ? String(r.version) : null;
    },
  });
  const serverViews = createServerViews(queryClient, userId);
  // Pulled rows light the live marks; screens drawn from server reads (posts, the agents page) read
  // again for every root that changed, the user's own pushes included (they come back in the pull).
  // A first sync (quiet) brings old versions: nothing opened before it has anything to read again.
  const offApplied = engine.onApplied((rows, o) => {
    marks.applied(rows, o);
    if (o.quiet) return;
    for (const root of new Set(rows.map((r) => rootOf(r)?.root).filter((r): r is string => !!r))) serverViews.changed(root);
  });
  // Live: a change made elsewhere (an agent over MCP, another phone) pulls at once, and so does a
  // (re)join of the channel, which may follow missed hints. Every screen re-reads the tables it lands in.
  const live = createLive(userId, { transport: supabaseLiveTransport(supabase), foreground: appForeground });
  live.on('sync', (p) => engine.signal(p));
  live.on('editing', marks.hint);
  live.onCatchUp(() => void engine.sync());
  const library = createExerciseLibrary(engine);
  const liveRecords = createLiveRecords(engine, library);
  const activeWorkout = createActiveWorkoutStore(engine, {
    onBackground: (fn) => {
      const sub = AppState.addEventListener('change', (s) => s !== 'active' && fn());
      return () => sub.remove();
    },
  });
  const templates = createTemplateStore(engine, { prefs: (id) => library.prefs().get(id) });
  const routines = createRoutineStore(engine);
  // Re-rank on every change to the running workout (cheap unless its done sets changed) and to the log.
  activeWorkout.subscribe((s) => liveRecords.update(s.workout));
  const offRecords = engine.subscribe([...WORKOUT_TABLES, ...LIBRARY_TABLES, 'weigh_ins'], () => liveRecords.update(activeWorkout.getState().workout));
  // A restored workout's ranks, off the first frame: they make no news.
  const firstRanks = setTimeout(() => liveRecords.update(activeWorkout.getState().workout), 0);
  const shares = createShareStore(engine);
  // The server's word on a pushed command the user should hear (a replaced edit, a renamed template).
  const offNotices = postAnswerNotices(engine, notices, (text) => AccessibilityInfo.announceForAccessibility(text));

  return {
    scope: { userId, queryClient, engine, live, marks, library, activeWorkout, templates, liveRecords, routines, shares },
    persister,
    maxCacheAge: MAX_CACHE_AGE,
    start() {
      const stopSync = startSync(engine);
      const stopLive = live.start();
      // Progress photos upload on their own queue, beside the outbox (lifestyle 2.4).
      const stopPhotos = startPhotoQueue(engine);
      // Health Connect or Apple Health: an import on every foreground, writes after changes (lifestyle 2.8).
      const stopHealth = startHealthSync(engine);
      // The OS wakes the app now and then for the signed-in user (stacks, imports, reminders, a sync).
      void registerBackgroundTask().catch((e: unknown) => console.warn('background: register failed', e));
      return () => {
        endLifestyleSession();
        stopHealth();
        stopPhotos();
        stopLive();
        stopSync();
      };
    },
    async dispose() {
      clearTimeout(firstRanks);
      activeWorkout.dispose();
      templates.dispose();
      offRecords();
      offApplied();
      offNotices();
      marks.dispose();
      await cache.seal();
    },
  };
}

/**
 * The scope's view of the query cache's file. The persister writes on a throttle, and the file belongs
 * to the host, which closes it once the last lease ends: after `seal` the scope writes nothing more
 * (a later scope for the user restores what was written), and `seal` resolves once the writes in
 * flight are done, so the lease ends only after them.
 */
function scopedCache(storage: KvStore) {
  let sealed = false;
  const inFlight = new Set<Promise<unknown>>();
  const track = <T,>(p: Promise<T>): Promise<T> => {
    inFlight.add(p);
    return p.finally(() => inFlight.delete(p));
  };
  return {
    getItem: (key: string) => (sealed ? Promise.resolve(null) : track(storage.getItem(key))),
    setItem: (key: string, value: string) => (sealed ? Promise.resolve() : track(storage.setItem(key, value))),
    removeItem: (key: string) => (sealed ? Promise.resolve() : track(storage.removeItem(key))),
    async seal() {
      sealed = true;
      await Promise.allSettled([...inFlight]);
    },
  };
}
