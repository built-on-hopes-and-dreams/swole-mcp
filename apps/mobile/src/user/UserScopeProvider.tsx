import { useSyncExternalStore, type PropsWithChildren } from 'react';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { API_CONTRACT_VERSION } from '@swole/shared';
import { deviceCatalog, userData } from '../data/open';
import { GateError, GateSkeleton } from './Gate';
import { createUserScope } from './scopeStores';
import { useLeasedScope } from './useLeasedScope';
import { UserScopeContext } from './UserScope';

/**
 * The signed-in user's scope (ADR 0058): the user's files come from the user data host on a lease
 * taken in an effect (user/useLeasedScope.ts), never during render. The skeleton shows until they are
 * open, with how far the device catalogue is when it is still being made; a failed open shows what
 * went wrong with Try again, which takes a new lease (the host opens from scratch). Sign-out or
 * another account closes the files through the host, which halts this lease first.
 */
export function UserScopeProvider({ userId, children }: PropsWithChildren<{ userId: string }>) {
  const shown = useLeasedScope(userData, userId, createUserScope);

  if (shown.kind === 'failed') {
    return (
      <GateError title="Couldn't open your data." retry={shown.retry} retrying={false}>
        {`Something went wrong opening your data on this phone: ${shown.error instanceof Error ? shown.error.message : String(shown.error)}`}
      </GateError>
    );
  }
  if (shown.kind === 'opening') return <Opening />;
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
function Opening() {
  const p = useSyncExternalStore(deviceCatalog.subscribe, deviceCatalog.progress);
  return <GateSkeleton progress={p ? { label: `Setting up the exercise and food catalogue on this phone (${p.done} of ${p.total})`, value: p.done / p.total } : null} />;
}
