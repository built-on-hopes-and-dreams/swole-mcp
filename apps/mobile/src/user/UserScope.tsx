import { createContext, use, useEffect, useMemo, type PropsWithChildren } from 'react';
import { SQLiteStorage } from 'expo-sqlite/kv-store';
import { QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { API_CONTRACT_VERSION } from '@swole/shared';
import { openLocalDb, type LocalDb } from '../data/db';
import { createSync, type SyncEngine } from '../data/sync';
import { createLive, type Live } from '../data/live';
import { createAgentEdits, type AgentEdits } from '../data/agentEdits';
import { createServerViews } from '../features/live/serverViews';
import { ownRowVersion } from '../data/pull';
import { appForeground, supabaseLiveTransport } from '../data/liveSupabase';
import { supabase } from '../auth/supabase';
import * as Crypto from 'expo-crypto';
import { AppState } from 'react-native';
import { createActiveWorkoutStore, type ActiveWorkoutStore } from '../features/workout/active';
import { createExerciseLibrary, loadBundledCatalog, type ExerciseLibrary } from '../features/exercises/library';
import { createTemplateStore, type TemplateStore } from '../features/templates/templates';
import { createLiveRecords, type LiveRecords } from '../features/performance/live';
import { createRoutineStore, type RoutineStore } from '../features/routines/routines';
import { createShareStore, type ShareStore } from '../features/social/shares';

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
  /** Local-first data the user creates, in `user-<id>.data.db` (ADR 0008). */
  db: LocalDb;
  sync: SyncEngine;
  /** The user's live channel (ADR 0030): a hint the moment their data changes elsewhere. */
  live: Live;
  /** What agents are editing and just changed, for the screens that show it (ADR 0030). */
  agentEdits: AgentEdits;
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

function createUserScope(userId: string): UserScope & { persister: ReturnType<typeof createAsyncStoragePersister> } {
  const storage = new SQLiteStorage(`user-${userId}.db`);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { gcTime: MAX_CACHE_AGE, staleTime: 30_000, retry: 2 } },
  });
  const persister = createAsyncStoragePersister({ storage, key: 'query-cache' });
  const db = openLocalDb(userId);
  // The library first: it lines the stored catalogue up with this app's snapshot before sync pulls.
  const library = createExerciseLibrary(db, { base: loadBundledCatalog(), uuid: Crypto.randomUUID, kick: () => sync.kick() });
  const agentEdits = createAgentEdits({ versionOf: (entity, id) => ownRowVersion(db, entity, id)?.version ?? null });
  const serverViews = createServerViews(queryClient, userId);
  const sync = createSync(db, {
    // A first pull (quiet) brings old versions: no screen opened before it has anything to read again.
    applied: (record, before, quiet) => {
      if (!quiet) serverViews.changed(record.entity);
      agentEdits.applied(record, before, quiet);
    },
    pushed: (entities) => entities.forEach(serverViews.changed),
  });
  // Live: a change made elsewhere (an agent over MCP, another phone) pulls at once, and so does a
  // (re)join of the channel, which may follow missed hints. Editors follow the local db (useLiveDraft).
  const live = createLive(userId, { transport: supabaseLiveTransport(supabase), foreground: appForeground });
  live.on('sync', () => sync.refresh());
  live.on('editing', agentEdits.hint);
  live.onCatchUp(() => sync.refresh());
  const liveRecords = createLiveRecords(db, library);
  const activeWorkout = createActiveWorkoutStore(db, sync, library, {
    uuid: Crypto.randomUUID,
    onBackground: (fn) => AppState.addEventListener('change', (s) => s !== 'active' && fn()),
    // Finishing reuses the live ranks' cached boards: the medals stored are the ones it showed.
    rank: liveRecords.ranksFor,
  });
  const templates = createTemplateStore(db, { uuid: Crypto.randomUUID, kick: () => sync.kick(), prefs: (id) => library.prefs().get(id) });
  const routines = createRoutineStore(db, {
    kick: () => sync.kick(),
    running: {
      get: () => {
        const w = activeWorkout.getState().workout;
        return w && { scheduled: w.scheduled, templateId: w.templateId };
      },
      set: (s) => activeWorkout.actions.setScheduled(s),
    },
  });
  // Re-rank on every change to the workout (cheap unless its done sets changed) and to the log.
  activeWorkout.subscribe((s) => liveRecords.update(s.workout));
  db.subscribe(['workouts', 'catalog_rows', 'exercises'], () => liveRecords.update(activeWorkout.getState().workout));
  // A restored workout's ranks, off the first frame: they make no news.
  setTimeout(() => liveRecords.update(activeWorkout.getState().workout), 0);
  const shares = createShareStore(db, { uuid: Crypto.randomUUID, kick: () => sync.kick() });
  return { userId, storage, queryClient, persister, db, sync, live, agentEdits, library, activeWorkout, templates, liveRecords, routines, shares };
}

export function UserScopeProvider({ userId, children }: PropsWithChildren<{ userId: string }>) {
  const scope = useMemo(() => createUserScope(userId), [userId]);
  // No close-on-unmount: StrictMode remounts would reuse a closed db. Unmounted scopes are GC'd;
  // the sync loop is stopped on sign-out so it can't push with the next user's token.
  // The live channel likewise closes on sign-out, so it can't hold the last user's token.
  useEffect(() => {
    const stopSync = scope.sync.start();
    const stopLive = scope.live.start();
    return () => {
      stopLive();
      stopSync();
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
