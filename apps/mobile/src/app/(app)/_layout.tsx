import type { ReactNode } from 'react';
import { useSession } from '../../auth/session';
import { UserScopeProvider } from '../../user/UserScopeProvider';
import { ProfileGate } from '../../user/ProfileGate';
import { MeaningProvider } from '../../features/exercises/MeaningSearch';
import { useEmbedder } from '../../features/exercises/embedder';

/** Signed-in area. Everything below gets the current user's isolated storage + query cache. */
export default function AppLayout() {
  const userId = useSession((s) => s.user?.id);
  if (!userId) return null; // guard in the root layout already redirects
  return (
    <UserScopeProvider key={userId} userId={userId}>
      <SearchModels>
        <ProfileGate />
      </SearchModels>
    </UserScopeProvider>
  );
}

/** The on-device search models for this user's library (ADR 0027). */
function SearchModels({ children }: { children: ReactNode }) {
  const embedder = useEmbedder();
  return <MeaningProvider embedder={embedder}>{children}</MeaningProvider>;
}
