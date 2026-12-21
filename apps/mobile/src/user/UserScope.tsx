import { createContext, use, useEffect, useMemo, type PropsWithChildren } from 'react';
import { SQLiteStorage } from 'expo-sqlite/kv-store';
import { QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { API_CONTRACT_VERSION, type Where } from '@swole/shared';
import type { Engine } from '../data/engine';
import { closeUserData, holdEngine, openAccounts, startSync, takeUserData } from '../data/open';
import { deleteForgotten, isForgotten } from '../data/forget';
import { createLive, type Live } from '../data/live';
import { createLiveMarks, rootKey, rootOf, type LiveMarks } from '../data/marks';
import { createServerViews } from '../features/live/serverViews';
import { appForeground, supabaseLiveTransport } from '../data/liveSupabase';
import { supabase } from '../auth/supabase';
import { AccessibilityInfo, AppState } from 'react-native';
import { createActiveWorkoutStore, type ActiveWorkoutStore } from '../features/workout/active';
import { LIBRARY_TABLES, createExerciseLibrary, type ExerciseLibrary } from '../features/exercises/library';
import { WORKOUT_TABLES } from '../features/workout/read';
import { createTemplateStore, type TemplateStore } from '../features/templates/templates';
import { createLiveRecords, type LiveRecords } from '../features/performance/live';
import { createRoutineStore, type RoutineStore } from '../features/routines/routines';
import { createShareStore, type ShareStore } from '../features/social/shares';
import { startPhotoQueue } from '../features/photos/service';
import { startHealthSync } from '../features/health/service';
import { registerBackgroundTask } from '../features/background/task';
import { endLifestyleSession } from '../features/lifestyle/session';
import { postAnswerNotices } from '../features/sync/answerNotices';
import { notices } from '../ui/notice/notices';

/**
 * "Row-level security" for on-device data: every user gets their own database file and their
 * own query cache. Code below the signed-in layout can only reach the *current* user's scope,
 * and nothing else in the app constructs storage — so one account can never read another's
 * prefs/workouts on a shared device. Logging out unmounts the scope; the file stays for that
 * user's next sign-in.
 */
export interface UserScope {
  userId: string;
  /** Key-value store in `user-<id>.db` (expo-sqlite kv-store): the persisted query cache. */
  storage: SQLiteStorage;
  queryClient: QueryClient;
  /**
   * The user's data (ADRs 0047–0049): the mirror in `user-<id>.rel.db` with the device catalogue
   * attached, every change a command run here first and synced (docs/features/sync.md).
   */
  engine: Engine;
  /** The user's live channel (ADR 0030): a hint the moment their data changes elsewhere. */
  live: Live;
  /** What agents are editing and just changed, for the screens that show it (ADR 0030). */
  marks: LiveMarks;
  /** Catalogue + the user's own exercises (ADR 0021). */
  library: ExerciseLibrary;
  activeWorkout: ActiveWorkoutStore;
  /** The user's workout templates and the template editor (ADR 0023). */
  templates: TemplateStore;
  /** Medals of the workout in progress, re-ranked as sets are ticked (ADR 0024). */
  liveRecords: LiveRecords;
  /** Workout routines: a plan of templates over the week (ADR 0025). */
  routines: RoutineStore;
  /** The user's posts to friends (ADR 0029). */
  shares: ShareStore;
}

const UserScopeContext = createContext<UserScope | null>(null);

const MAX_CACHE_AGE = 1000 * 60 * 60 * 24 * 30; // 30 days of offline-ready data

function createUserScope(userId: string): UserScope & { persister: ReturnType<typeof createAsyncStoragePersister>; releaseOpen: () => void } {
  const storage = new SQLiteStorage(`user-${userId}.db`);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { gcTime: MAX_CACHE_AGE, staleTime: 30_000, retry: 2 } },
  });
  const persister = createAsyncStoragePersister({ storage, key: 'query-cache' });
  // Held from here, before any effect runs: a background run that ends meanwhile leaves it open.
  const { engine, release: releaseOpen } = takeUserData(userId);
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
  engine.onApplied((rows, o) => {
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
    onBackground: (fn) => AppState.addEventListener('change', (s) => s !== 'active' && fn()),
  });
  const templates = createTemplateStore(engine, { prefs: (id) => library.prefs().get(id) });
  const routines = createRoutineStore(engine);
  // Re-rank on every change to the running workout (cheap unless its done sets changed) and to the log.
  activeWorkout.subscribe((s) => liveRecords.update(s.workout));
  engine.subscribe([...WORKOUT_TABLES, ...LIBRARY_TABLES, 'weigh_ins'], () => liveRecords.update(activeWorkout.getState().workout));
  // A restored workout's ranks, off the first frame: they make no news.
  setTimeout(() => liveRecords.update(activeWorkout.getState().workout), 0);
  const shares = createShareStore(engine);
  // The server's word on a pushed command the user should hear (a replaced edit, a renamed template).
  postAnswerNotices(engine, notices, (text) => AccessibilityInfo.announceForAccessibility(text));
  return { userId, storage, queryClient, persister, engine, live, marks, library, activeWorkout, templates, liveRecords, routines, shares, releaseOpen };
}

export function UserScopeProvider({ userId, children }: PropsWithChildren<{ userId: string }>) {
  const scope = useMemo(() => createUserScope(userId), [userId]);
  // No close-on-unmount: StrictMode remounts would reuse a closed db. Unmounted scopes are GC'd;
  // syncing is stopped on sign-out so it can't push with the next user's token.
  // The live channel likewise closes on sign-out, so it can't hold the last user's token.
  useEffect(() => {
    // While signed in, the background task uses this engine instead of opening another on the same file.
    const release = holdEngine(scope.engine);
    // The effect's hold now keeps the engine: the one taken at open time is given back (once).
    scope.releaseOpen();
    const stopSync = startSync(scope.engine);
    const stopLive = scope.live.start();
    // Progress photos upload on their own queue, beside the outbox (lifestyle 2.4).
    const stopPhotos = startPhotoQueue(scope.engine);
    // Health Connect or Apple Health: an import on every foreground, writes after changes (lifestyle 2.8).
    const stopHealth = startHealthSync(scope.engine);
    // The OS wakes the app now and then for the signed-in user (stacks, imports, reminders, a sync).
    void registerBackgroundTask().catch((e) => console.warn('background: register failed', e));
    return () => {
      endLifestyleSession();
      release();
      stopHealth();
      stopPhotos();
      stopLive();
      stopSync();
      // A deleted account (build spec §11): its files leave the phone once nothing uses them.
      if (isForgotten(scope.userId)) {
        closeUserData(scope.userId);
        scope.storage.closeSync();
        void deleteForgotten(openAccounts());
      }
    };
  }, [scope]);

  return (
    <UserScopeContext value={scope}>
      <PersistQueryClientProvider
        client={scope.queryClient}
        // `buster`: a cache written by an older app/contract is discarded on restore
        // (https://tanstack.com/query/latest/docs/framework/react/plugins/persistQueryClient#cache-busting).
        persistOptions={{ persister: scope.persister, maxAge: MAX_CACHE_AGE, buster: String(API_CONTRACT_VERSION) }}
      >
        {children}
      </PersistQueryClientProvider>
    </UserScopeContext>
  );
}

export function useUserScope(): UserScope {
  const scope = use(UserScopeContext);
  if (!scope) throw new Error('useUserScope must be used inside the signed-in layout');
  return scope;
}
