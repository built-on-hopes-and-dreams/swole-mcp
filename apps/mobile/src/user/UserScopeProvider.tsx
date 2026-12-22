import type { PropsWithChildren } from 'react';
import { deviceCatalog, userData } from '../data/open';
import type { UserFiles } from '../data/userFiles';
import { ScopeProvider } from './ScopeProvider';
import { scopeServices } from './scopeServices';
import { createUserScope } from './scopeStores';

/** The phone's scope over a user's open files (one function for every lease, so a re-render takes no new one). */
const makeScope = (files: UserFiles) => createUserScope(files, scopeServices);

/** The signed-in user's scope on the phone (ADR 0058): user/ScopeProvider.tsx over the phone's user data host, catalogue and services. */
export function UserScopeProvider({ userId, children }: PropsWithChildren<{ userId: string }>) {
  return (
    <ScopeProvider host={userData} catalogue={deviceCatalog} make={makeScope} userId={userId}>
      {children}
    </ScopeProvider>
  );
}
