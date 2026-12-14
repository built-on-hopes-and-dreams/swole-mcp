import { Stack } from 'expo-router';
import { View } from 'react-native';
import { ActiveWorkoutBar, useWorkoutBarSpace } from '../../../features/workout/ActiveWorkoutBar';
import { useTheme } from '../../../theme/ThemeProvider';
import { DRAWER_SCREEN } from '../../../ui/drawer/Drawer';
import { OverlayInsetProvider } from '../../../ui/overlayInset';
import { PAGE_ANIMATION } from '../../../navigation/transitions';

// The tabs are the base of this stack, so a deep link to a pushed screen still has them under it.
export const unstable_settings = { initialRouteName: '(tabs)' };

export default function MainLayout() {
  const t = useTheme();
  const barSpace = useWorkoutBarSpace();
  return (
    <View style={{ flex: 1 }}>
      <OverlayInsetProvider value={barSpace}>
        <Stack screenOptions={{ headerShown: false, animation: PAGE_ANIMATION, contentStyle: { backgroundColor: t.colors.canvas } }}>
          {/* Drawers: transparent modal routes; the Drawer component animates them (ui/drawer). */}
          <Stack.Screen name="workout/add" options={DRAWER_SCREEN} />
          <Stack.Screen name="exercise/[id]" options={DRAWER_SCREEN} />
        </Stack>
      </OverlayInsetProvider>
      {/* Lets the user roam the app mid-workout; always one tap back in. */}
      <ActiveWorkoutBar />
    </View>
  );
}
