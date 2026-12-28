import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Stack } from 'expo-router';
import { SERVER_CALL_TIMEOUT_MS, type Engine } from '../data/engine';
import { useLocal } from '../data/hooks';
import { useOnline } from '../lib/useOnline';
import { useTheme } from '../theme/ThemeProvider';
import { GateError, GateSkeleton } from './Gate';
import { useUserScope } from './UserScope';

/** What the gate reads of the profile row: whether the first sync brought it, and whether onboarding is done. */
type ProfileState = 'missing' | 'new' | 'onboarded';
const profileState = (engine: Engine): ProfileState => {
  const [row] = engine.read('profiles', {}, [], 1);
  return !row ? 'missing' : row.onboarded_at == null ? 'new' : 'onboarded';
};

/**
 * Profile gate = one guard on the first load: the user's profile row on the phone, and nothing the
 * server has to say (ADR 0079). A returning user renders from it on the first frame, offline and after an
 * update too (data/upgrade.ts); a brand-new account (or a reinstall) waits for the first sync of its rows
 * (skeleton). Once the app is shown it stays mounted: a snapshot swaps the mirror in one transaction, so the row never goes missing.
 * The gate hears only the row's state (not every profile edit), and the stack re-renders only when
 * onboarding flips or the theme's canvas changes, never on a sync or a command.
 * Finishing onboarding is the server's to say: its row brings `onboarded_at` and the guard swaps the
 * stacks, with no navigation calls. It swaps one way only: once the app is open, nothing takes the
 * user back to onboarding.
 */
export function ProfileGate() {
  const { engine } = useUserScope();
  const profile = useLocal(engine, ['profiles'], () => profileState(engine), [], () => profileState(engine));
  // Which stack shows, once the row is there; kept from then on, so nothing later unmounts the app.
  const onboardedRef = useRef<boolean | null>(null);
  if (profile !== 'missing') onboardedRef.current ||= profile === 'onboarded';
  const onboarded = onboardedRef.current;
  if (onboarded === null) return <FirstLoad engine={engine} />;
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

/**
 * Before the first load: the skeleton for as long as the server may still be waking (it sleeps when idle, and
 * can fail calls while it starts), with syncs tried again behind it (data/open.ts startSync). Then, or at once
 * with no connection or for a failure waiting won't cure, what is wrong in its own words. Hears only the sync's own state changes; a sync that
 * gets through opens the app from either.
 */
function FirstLoad({ engine }: { engine: Engine }) {
  const online = useOnline();
  const sync = useLocal(engine, ['_status'], () => engine.status(), [], () => {
    const s = engine.status();
    return `${s.lastError}|${s.upgradeRequired}|${s.snapshotting}`;
  });
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setWaited(true), SERVER_CALL_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, []);
  const [retrying, setRetrying] = useState(false);
  const retry = () => {
    setRetrying(true);
    void engine.sync().finally(() => setRetrying(false));
  };
  // No answer, or a server in trouble, may be one that is waking.
  const waking = sync.fault === 'silent' || sync.fault === 'server';
  const failed = sync.fault != null && !sync.snapshotting && (!waking || !online || waited);
  if (!failed) return <GateSkeleton progress={{ label: 'Getting your data from Swole. This happens once on this phone and needs the internet. It can take a minute if the server was asleep.' }} />;
  const [title, words] = sync.upgradeRequired
    ? ['Update Swole.', "This version is too old to load your data. Swole is looking for the new one."]
    : !online
      ? ["You're offline.", 'Swole needs the internet once to get your data onto this phone. Connect, and it goes on by itself.']
      : sync.fault === 'phone'
        ? ["Couldn't load your data.", `Something went wrong storing it on this phone (${sync.lastError}). Your data is safe on Swole.`]
        : sync.fault !== 'silent'
          ? ["Couldn't load your data.", `Your connection works, but something went wrong on Swole's side (${sync.lastError}). Your data is safe there. Swole keeps trying.`]
          : ["Swole isn't answering.", "Your phone is online, but Swole's server hasn't answered yet. Swole keeps trying, and you can try now."];
  return (
    <GateError title={title!} retry={retry} retrying={retrying}>
      {words}
    </GateError>
  );
}
