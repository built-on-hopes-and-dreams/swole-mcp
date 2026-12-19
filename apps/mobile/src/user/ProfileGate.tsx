import { memo, useMemo, useRef } from 'react';
import { Stack } from 'expo-router';
import { View } from 'react-native';
import { signOut } from '../auth/session';
import type { Engine } from '../data/engine';
import { useLocal } from '../data/hooks';
import { useTheme } from '../theme/ThemeProvider';
import { PrimaryButton } from '../ui/Button';
import { Masthead } from '../ui/Masthead';
import { Screen } from '../ui/Screen';
import { Skeleton } from '../ui/Skeleton';
import { Body, Display } from '../ui/Text';
import { TextButton } from '../ui/TextButton';
import { useMe } from './me';
import { useUserScope } from './UserScope';

/** What the gate reads of the profile row: whether the first sync brought it, and whether onboarding is done. */
type ProfileState = 'missing' | 'new' | 'onboarded';
const profileState = (engine: Engine): ProfileState => {
  const [row] = engine.read('profiles', {}, [], 1);
  return !row ? 'missing' : row.onboarded_at == null ? 'new' : 'onboarded';
};

/**
 * Profile gate = one guard on the first load: who the user is (the cached /me) and their profile row
 * on the phone. A returning user renders from both on the first frame; a brand-new account (or a
 * reinstall) waits for its first /me and the first sync of its rows (skeleton). Once the app is shown
 * it stays mounted: a snapshot swaps the mirror in one transaction, so the row never goes missing.
 * The gate hears only the row's state (not every profile edit), and the stack re-renders only when
 * onboarding flips or the theme's canvas changes, never on a sync, a command or a /me refetch.
 * Finishing onboarding stamps `onboarded_at` on the phone at once and the guard swaps the stacks —
 * no navigation calls.
 */
export function ProfileGate() {
  const me = useMe();
  const { engine } = useUserScope();
  const profile = useLocal(engine, ['profiles'], () => profileState(engine), [], () => profileState(engine));
  // Which stack shows, once both have loaded; kept from then on, so nothing later unmounts the app.
  const onboardedRef = useRef<boolean | null>(null);
  if (me.data && profile !== 'missing') onboardedRef.current = profile === 'onboarded';
  const onboarded = onboardedRef.current;
  if (onboarded === null) return <FirstLoad engine={engine} me={me} hasProfile={profile !== 'missing'} />;
  return <AppStack onboarded={onboarded} />;
}

/** The signed-in stacks: (main) once onboarded, onboarding before. */
const AppStack = memo(function AppStack({ onboarded }: { onboarded: boolean }) {
  const t = useTheme();
  const screenOptions = useMemo(() => ({ headerShown: false, animation: 'fade' as const, contentStyle: { backgroundColor: t.colors.canvas } }), [t.colors.canvas]);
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
});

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
