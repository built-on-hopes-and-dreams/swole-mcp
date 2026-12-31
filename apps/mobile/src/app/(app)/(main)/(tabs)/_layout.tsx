import { useRef, type ComponentRef } from 'react';
import { View } from 'react-native';
import { BlurTargetView } from 'expo-blur';
import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';
import { TABS } from '../../../../navigation/tabs';
import { useTabBadges } from '../../../../navigation/useTabBadges';
import { useTheme } from '../../../../theme/ThemeProvider';
import { useBottomSpace } from '../../../../features/workout/ActiveWorkoutBar';
import { OverlayInsetProvider } from '../../../../ui/overlayInset';
import { HandToPill, TabPill } from '../../../../ui/pill/TabPill';
import type { BlurTarget } from '../../../../ui/backdrop/Backdrop';

// Open on Dashboard though it sits third; Back from another tab returns here (initialRoute).
export const unstable_settings = { initialRouteName: 'index' };

/**
 * The app's five sections, side by side; its button in the pill opens one, and nothing else
 * does (ADR 0064: a swipe between tabs took drags meant for the page). Expo Router's own bottom tabs (`expo-router/js-tabs`), so which
 * tab is open is one fact: under the top tabs' pager a page that had slid in late put its own tab back for a moment (ADR 0114). The pill floats over them
 * (ADR 0106): it blurs what is under it, so it is drawn beside the pages, not as the navigator's own bar. Pages run to the screen's bottom
 * edge behind it and pad their end by its height (`useBottomSpace`). Every tab is drawn at launch over a skeleton (`TabBody`, ADR 0044); its
 * content draws the first time it's opened. Screens pushed from a tab (workout, profile, …)
 * live in the parent stack and cover the pill.
 */
export default function TabsLayout() {
  const t = useTheme();
  const pages = useRef<ComponentRef<typeof View>>(null);
  return (
    <OverlayInsetProvider value={useBottomSpace('tabs')}>
      <View style={{ flex: 1 }}>
        <BlurTargetView ref={pages} style={{ flex: 1, backgroundColor: t.colors.canvas }}>
          <Tabs
            // Back from another tab returns to Dashboard, the initial route, not to the first tab.
            backBehavior="initialRoute"
            tabBar={({ state, emitter, navigateToTab }: BottomTabBarProps) => <HandToPill state={state} emitter={emitter} open={navigateToTab} />}
            screenOptions={{ headerShown: false, lazy: false, sceneStyle: { backgroundColor: t.colors.canvas } }}
          >
            {TABS.map((tab) => (
              <Tabs.Screen key={tab.name} name={tab.name} />
            ))}
          </Tabs>
        </BlurTargetView>
        <Bar over={pages} />
      </View>
    </OverlayInsetProvider>
  );
}

/** The pill, with each section's waiting count. */
function Bar({ over }: { over: BlurTarget }) {
  return <TabPill over={over} badges={useTabBadges()} />;
}
