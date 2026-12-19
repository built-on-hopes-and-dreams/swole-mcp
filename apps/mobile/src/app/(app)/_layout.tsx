import { useEffect, useState, type ReactNode } from 'react';
import { useSession } from '../../auth/session';
import { UserScopeProvider } from '../../user/UserScope';
import { ProfileGate } from '../../user/ProfileGate';
import { MeaningProvider } from '../../features/exercises/MeaningSearch';
import { useEmbedder } from '../../features/exercises/embedder';
import { foodPackLoaded, loadFoodPack } from '../../data/foodPack';

/** Signed-in area. Everything below gets the current user's isolated storage + query cache. */
export default function AppLayout() {
  const userId = useSession((s) => s.user?.id);
  const packReady = useFoodPack();
  if (!userId) return null; // guard in the root layout already redirects
  // The device catalogue is made from the food pack on first launch: its file must be on disk first.
  if (!packReady) return null;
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

/** True once the food pack's file is on disk (a moment on first launch, at once after). */
function useFoodPack(): boolean {
  const [ready, setReady] = useState(foodPackLoaded);
  const [failed, setFailed] = useState<unknown>(null);
  if (failed) throw failed; // to the error screen: the app can't open data without its catalogue
  useEffect(() => {
    if (ready) return;
    let live = true;
    loadFoodPack().then(
      () => live && setReady(true),
      (e: unknown) => live && setFailed(e),
    );
    return () => {
      live = false;
    };
  }, [ready]);
  return ready;
}
