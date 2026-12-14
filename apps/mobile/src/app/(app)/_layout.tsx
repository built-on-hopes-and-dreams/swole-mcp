import type { ReactNode } from 'react';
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
 * Profile gate = one guard derived from the cached /me. A returning user renders from cache on
 * the first frame; a brand-new account waits for its first /me (skeleton). Finishing onboarding
 * stamps `onboardedAt` in that cache and the guard swaps the stacks — no navigation calls.
 */
function ProfileGate() {
  const t = useTheme();
  const me = useMe();
  if (!me.data) return me.isError ? <GateError retry={() => me.refetch()} retrying={me.isFetching} /> : <GateSkeleton />;
  const onboarded = me.data.profile.onboardedAt !== null;
  return (
    <Stack screenOptions={{ headerShown: false, animation: 'fade', contentStyle: { backgroundColor: t.colors.canvas } }}>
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
