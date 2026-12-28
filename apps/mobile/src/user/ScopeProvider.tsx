/**
 * The signed-in user's scope over a lease from the user data host (ADR 0058), for UserScopeProvider,
 * which binds it to the phone's host, catalogue and scope. RN-free, so render tests run it over the
 * real host on the fake expo-sqlite, with the real scope.
 *
 * The user's files come on a lease taken in an effect (user/useLeasedScope.ts), never during render.
 * The skeleton shows until they are open, with how far the device catalogue is when it is still being
 * made; a failed open shows what went wrong with Try again, which takes a new lease (the host opens
 * from scratch). Sign-out or another account closes the files through the host, which halts this
 * lease first.
 */
import { useSyncExternalStore, type PropsWithChildren } from 'react';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { API_CONTRACT_VERSION } from '@swole/shared';
import type { DeviceCatalog } from '../data/deviceCatalog';
import type { UserDataHost } from '../data/userData';
import type { UserFiles } from '../data/userFiles';
import { GateError, GateSkeleton } from './Gate';
import type { UserScopeParts } from './scopeStores';
import { useLeasedScope } from './useLeasedScope';
import { UserScopeContext } from './UserScope';

export function ScopeProvider({
  host,
  catalogue,
  make,
  userId,
  children,
}: PropsWithChildren<{
  host: Pick<UserDataHost, 'acquire'>;
  catalogue: Pick<DeviceCatalog, 'subscribe' | 'progress'>;
  /** Makes the scope over the user's open files (stable: a new one is a new lease). */
  make: (files: UserFiles) => UserScopeParts;
  userId: string;
}>) {
  const shown = useLeasedScope(host, userId, make);

  if (shown.kind === 'failed') {
    // One failure, or that and what closing the files met.
    const all: unknown[] = shown.error instanceof AggregateError ? shown.error.errors : [shown.error];
    const why = all.map((e) => (e instanceof Error ? e.message : String(e))).join('; ');
    // SQLITE_FULL in SQLite's own words (https://sqlite.org/rescode.html#full).
    return /database or disk is full/.test(why) ? (
      <GateError title="Your phone is full." retry={shown.retry} retrying={false}>
        Swole needs a little free space to open. Nothing on this phone was changed.
      </GateError>
    ) : (
      <GateError title="Couldn't open your data." retry={shown.retry} retrying={false}>
        {`Nothing on this phone was changed. What went wrong: ${why}`}
      </GateError>
    );
  }
  if (shown.kind === 'opening') return <Opening catalogue={catalogue} />;
  const { scope, persister, maxCacheAge } = shown.parts;
  return (
    <UserScopeContext value={scope}>
      <PersistQueryClientProvider
        client={scope.queryClient}
        // `buster`: a cache written by an older app/contract is discarded on restore
        // (https://tanstack.com/query/latest/docs/framework/react/plugins/persistQueryClient#cache-busting).
        persistOptions={{ persister, maxAge: maxCacheAge, buster: String(API_CONTRACT_VERSION) }}
      >
        {children}
      </PersistQueryClientProvider>
    </UserScopeContext>
  );
}

/** The skeleton, with how far the device catalogue is while it is being made (first launch, a new layout). */
function Opening({ catalogue }: { catalogue: Pick<DeviceCatalog, 'subscribe' | 'progress'> }) {
  const p = useSyncExternalStore(catalogue.subscribe, catalogue.progress);
  return <GateSkeleton progress={p ? { label: `Setting up the exercise and food catalogue on this phone (${p.done} of ${p.total})`, value: p.done / p.total } : null} />;
}
