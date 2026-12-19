import { useMemo, useRef, type ReactNode } from 'react';
import { Stack } from 'expo-router';
import { View } from 'react-native';
import { signOut, useSession } from '../../auth/session';
import { useTheme } from '../../theme/ThemeProvider';
import { PrimaryButton } from '../../ui/Button';
import { Masthead } from '../../ui/Masthead';
import { Screen } from '../../ui/Screen';
import { Skeleton } from '../../ui/Skeleton';
import { Body, Display } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { UserScopeProvider } from '../../user/UserScope';
import { MeaningProvider } from '../../features/exercises/MeaningSearch';
import { useEmbedder } from '../../features/exercises/embedder';
import { useMe } from '../../user/me';
import { useLocalProfile } from '../../features/profile/data';
import type { Engine } from '../../data/engine';
import { useLocal } from '../../data/hooks';
import { useUserScope } from '../../user/UserScope';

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

/**
 * Profile gate = one guard on the first load: who the user is (the cached /me) and their profile rows
 * on the phone. A returning user renders from both on the first frame; a brand-new account (or a
 * reinstall) waits for its first /me and the first sync of its rows (skeleton). Once the app is shown
 * it stays mounted: a snapshot swaps the mirror in one transaction, so the rows never go missing, and
 * no sync, command or snapshot re-renders the stack. Finishing onboarding stamps `onboarded_at` on the
 * phone at once and the guard swaps the stacks — no navigation calls.
 */
function ProfileGate() {
  const t = useTheme();
  const me = useMe();
  const { engine } = useUserScope();
  const profile = useLocalProfile();
  // Which stack shows, once both have loaded; kept from then on, so nothing later unmounts the app.
  const onboardedRef = useRef<boolean | null>(null);
  if (me.data && profile) onboardedRef.current = profile.onboardedAt !== null;
  const onboarded = onboardedRef.current;
  const screenOptions = useMemo(() => ({ headerShown: false, animation: 'fade' as const, contentStyle: { backgroundColor: t.colors.canvas } }), [t.colors.canvas]);
  if (onboarded === null) return <FirstLoad engine={engine} me={me} hasProfile={!!profile} />;
  return (
    <Stack screenOptions={screenOptions}>
      {/* redirectTo: a new account arrives aimed at (main); without it the failed guard renders nothing. */}
      <Stack.Protected guard={onboarded} redirectTo="onboarding">
        <Stack.Screen name="(main)" />
      </Stack.Protected>
      <Stack.Protected guard={!onboarded} redirectTo="(main)">
        <Stack.Screen name="onboarding" />
      </Stack.Protected>
    </Stack>
  );
}

/** Before the first load: the skeleton, or "Can't reach Swole" once a sync failed with nothing to show. Hears only the sync's own state changes. */
function FirstLoad({ engine, me, hasProfile }: { engine: Engine; me: ReturnType<typeof useMe>; hasProfile: boolean }) {
  const sync = useLocal(engine, ['_status'], () => engine.status(), [], () => {
    const s = engine.status();
    return `${s.lastError != null}|${s.snapshotting}`;
  });
  const failed = me.isError || (!hasProfile && sync.lastError != null && !sync.snapshotting);
  return failed ? (
    <GateError
      retry={() => {
        if (me.isError) void me.refetch();
        if (!hasProfile) void engine.sync();
      }}
      retrying={me.isFetching || sync.snapshotting}
    />
  ) : (
    <GateSkeleton />
  );
}

function GateSkeleton() {
  const t = useTheme();
  return (
    <Screen scroll={false}>
      <Masthead />
      <View style={{ marginTop: t.space.xl, gap: t.space.md }}>
        <Skeleton width="100%" height={3} />
        <Skeleton width="40%" height={12} />
        <Skeleton width="80%" height={58} />
        <Skeleton width="60%" height={58} />
      </View>
    </Screen>
  );
}

function GateError({ retry, retrying }: { retry: () => void; retrying: boolean }) {
  const t = useTheme();
  return (
    <Screen
      scroll={false}
      footer={<PrimaryButton label="Try again" busy={retrying} onPress={retry} />}
    >
      <Masthead right={<TextButton label="Sign out" onPress={signOut} />} />
      <View style={{ marginTop: t.space.xl, gap: t.space.md }}>
        <Display size={32}>Can't reach Swole.</Display>
        <Body tone="muted">We need to load your profile once before you start. Check your connection and try again.</Body>
      </View>
    </Screen>
  );
}
