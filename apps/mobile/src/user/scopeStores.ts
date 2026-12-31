/**
 * The per-user stores and services over a user's open files (ADR 0058): made by UserScopeProvider once
 * its lease from the user data host is ready, and disposed before that lease ends. The files outlive
 * a scope (a remount makes a new scope over the same open files), so a scope takes back everything it
 * registered on the engine and every timer it started, and writes what was typed before it goes.
 *
 * RN-free: what the scope needs of the phone (the live channel's transport, the app's foreground and
 * background, the screen reader, the services it starts) comes in as ScopeServices (user/scopeServices.ts
 * on the phone), so render tests make the real scope over the real host.
 */
import { failed, notSaved } from '../ui/notice/notSaved';
import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import type { Where } from '@swole/shared';
import type { Engine } from '../data/engine';
import type { KvStore, UserFiles } from '../data/userFiles';
import { createLive, type Foreground, type LiveTransport } from '../data/live';
import { createLiveMarks, rootKey, rootOf } from '../data/marks';
import { createServerViews } from '../features/live/serverViews';
import { createActiveWorkoutStore } from '../features/workout/active';
import { LIBRARY_TABLES, createExerciseLibrary } from '../features/exercises/library';
import { WORKOUT_TABLES } from '../features/workout/read';
import { createTemplateStore } from '../features/templates/templates';
import { createLiveRecords } from '../features/performance/live';
import { createRoutineStore } from '../features/routines/routines';
import { createShareStore } from '../features/social/shares';
import { postAnswerNotices } from '../features/sync/answerNotices';
import { postRefusals } from '../features/sync/refusals';
import { notices } from '../ui/notice/notices';
import type { UserScope } from './UserScope';
import type { ScopeParts } from './useLeasedScope';

/** What a scope needs of the phone. */
export interface ScopeServices {
  /** The live channel's transport and the app's foreground (data/liveSupabase.ts). */
  live: { transport: LiveTransport; foreground: Foreground };
  /** Calls `fn` whenever the app leaves the foreground; returns stop. */
  onBackground: (fn: () => void) => () => void;
  /** Says a notice to the screen reader. */
  announce: (text: string) => void;
  /** Opens Today, where "Didn't save" lists what the server refused. */
  openRefusals: () => void;
  /** Starts the services that run while the scope's screens are up (sync, the photo queue, health sync, the background task's registration). Returns stop. */
  start: (engine: Engine) => () => void;
}

const MAX_CACHE_AGE = 1000 * 60 * 60 * 24 * 30; // 30 days of offline-ready data

export interface UserScopeParts extends ScopeParts {
  scope: UserScope;
  /** The query cache's persister, over the scope's own view of the cache file. */
  persister: ReturnType<typeof createAsyncStoragePersister>;
  maxCacheAge: number;
  /** Starts syncing, the live channel, the photo queue, health sync and the background task's registration. Returns stop. */
  start(): () => void;
  /** Writes what was typed (the workout's values, then the template draft), takes back the engine listeners and timers, and resolves once those writes are on the file and the cache's writes in flight are done. */
  dispose(): Promise<void>;
}

export function createUserScope(files: UserFiles, services: ScopeServices): UserScopeParts {
  const { userId, engine } = files;
  const cache = scopedCache(files.storage);
  const queryClient = new QueryClient({
    // A change the server refused is said, as one made on the phone is (ADR 0081), unless its screen says it (`meta.said`).
    mutationCache: new MutationCache({
      onError: (e, _v, _r, m) => {
        const what = String(m.options.mutationKey?.join(' ') ?? 'a change');
        if (m.meta?.said) failed(what, e);
        else notSaved(what, e);
      },
    }),
    // Its screen says what to do; what broke is kept here.
    queryCache: new QueryCache({ onError: (e, q) => void failed(`reading ${String(q.queryKey[1] ?? q.queryKey[0])}`, e) }),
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
  const live = createLive(userId, services.live);
  live.on('sync', (p) => engine.signal(p));
  live.on('editing', marks.hint);
  live.onCatchUp(() => void engine.sync());
  // A friend request, an answer to yours, a cheer: shown on whatever is open, the moment it happens (ADR 0105).
  live.on('social', serverViews.people);
  live.onCatchUp(serverViews.people);
  const library = createExerciseLibrary(engine);
  const liveRecords = createLiveRecords(engine, library);
  const activeWorkout = createActiveWorkoutStore(engine, { onBackground: services.onBackground });
  const templates = createTemplateStore(engine, { prefs: (id) => library.prefs().get(id) });
  const routines = createRoutineStore(engine);
  // Re-rank on every change to the running workout (cheap unless its done sets changed) and to the log.
  activeWorkout.subscribe((s) => liveRecords.update(s.workout));
  const offRecords = engine.subscribe([...WORKOUT_TABLES, ...LIBRARY_TABLES, 'body_measurements'], () => liveRecords.update(activeWorkout.getState().workout));
  // A restored workout's ranks, off the first frame: they make no news.
  const firstRanks = setTimeout(() => liveRecords.update(activeWorkout.getState().workout), 0);
  const shares = createShareStore(engine);
  // The server's word on a pushed command the user should hear (a replaced edit, a renamed template).
  const offNotices = postAnswerNotices(engine, notices, services.announce);
  // A change the server refused after the phone showed it: told on whatever screen is open.
  const offRefusals = postRefusals(engine, notices, services.announce, services.openRefusals);

  return {
    scope: { userId, queryClient, engine, live, marks, library, activeWorkout, templates, liveRecords, routines, shares },
    persister,
    maxCacheAge: MAX_CACHE_AGE,
    start() {
      const stopServices = services.start(engine);
      const stopLive = live.start();
      return () => {
        stopLive();
        stopServices();
      };
    },
    async dispose() {
      clearTimeout(firstRanks);
      // What was typed goes first: the running workout's values, then the template editor's draft.
      activeWorkout.dispose();
      templates.dispose();
      offRecords();
      offApplied();
      offNotices();
      offRefusals();
      marks.dispose();
      // The lease ends only once those writes are on the file, and the query cache's last writes are done.
      await engine.settled();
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
