import { useMemo, type ReactNode } from 'react';
import { Stack } from 'expo-router';
import { View } from 'react-native';
import { ActiveWorkoutBar, useBottomSpace } from '../../../features/workout/ActiveWorkoutBar';
import { NotificationsHost } from '../../../features/notifications/NotificationsHost';
import { useTheme } from '../../../theme/ThemeProvider';
import { DRAWER_SCREEN } from '../../../ui/drawer/Drawer';
import { OverlayInsetProvider } from '../../../ui/overlayInset';
import { SnackbarHost } from '../../../ui/snackbar/SnackbarHost';
import { PerfProfiler } from '../../../lib/PerfProfiler';
import { PAGE_ANIMATION } from '../../../navigation/transitions';

// The tabs are the base of this stack, so a deep link to a pushed screen still has them under it.
export const unstable_settings = { initialRouteName: '(tabs)' };

const profileId = ({ params }: { params?: Record<string, unknown> }) => (typeof params?.username === 'string' ? params.username : undefined);

export default function MainLayout() {
  const t = useTheme();
  // Built once per theme. The bar's spacing depends on the route, so it lives in BarSpace below:
  // computing it here re-rendered the whole stack (every screen in it) on each navigation.
  const stack = useMemo(
    () => (
      <Stack screenOptions={{ headerShown: false, animation: PAGE_ANIMATION, contentStyle: { backgroundColor: t.colors.canvas } }}>
        {/* Drawers: transparent modal routes; the Drawer component animates them (ui/drawer). */}
        <Stack.Screen name="workout/add" options={DRAWER_SCREEN} />
        <Stack.Screen name="exercise/[id]" options={DRAWER_SCREEN} />
        <Stack.Screen name="diet/portion" options={DRAWER_SCREEN} />
        <Stack.Screen name="diet/entry" options={DRAWER_SCREEN} />
        <Stack.Screen name="diet/quick" options={DRAWER_SCREEN} />
        <Stack.Screen name="body/weigh" options={DRAWER_SCREEN} />
        <Stack.Screen name="body/fat" options={DRAWER_SCREEN} />
        <Stack.Screen name="sleep/log" options={DRAWER_SCREEN} />
        <Stack.Screen name="sleep/checkin" options={DRAWER_SCREEN} />
        {/* One screen per person: opening a profile that is already in the stack brings that one
            forward instead of stacking another copy, so friend-of-friend hops never pile up (ADR 0045). */}
        <Stack.Screen name="social/u/[username]" getId={profileId} />
      </Stack>
    ),
    [t.colors.canvas],
  );
  return (
    <View style={{ flex: 1 }}>
      <PerfProfiler id="screens">
        <BarSpace>{stack}</BarSpace>
      </PerfProfiler>
      {/* Lets the user roam the app mid-workout; always one tap back in. */}
      <ActiveWorkoutBar />
      <NotificationsHost />
      {/* What a destructive or bulk action did, with Undo (lifestyle principle 10). */}
      <BarSpace>
        <SnackbarHost />
      </BarSpace>
    </View>
  );
}

/** Tells screens how much the workout bar covers. Re-renders with the route; its children don't. */
function BarSpace({ children }: { children: ReactNode }) {
  return <OverlayInsetProvider value={useBottomSpace('screen')}>{children}</OverlayInsetProvider>;
}
