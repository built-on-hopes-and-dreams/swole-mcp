import TopTabs, { type MaterialTopTabBarProps } from 'expo-router/js-top-tabs';
import { TABS } from '../../../../navigation/tabs';
import { useTabBadges } from '../../../../navigation/useTabBadges';
import { useTheme } from '../../../../theme/ThemeProvider';
import { useBottomSpace } from '../../../../features/workout/ActiveWorkoutBar';
import { OverlayInsetProvider } from '../../../../ui/overlayInset';
import { ControlPane } from '../../../../ui/ControlPane';

// Open on Dashboard though it sits third; Back from another tab returns here (initialRoute).
export const unstable_settings = { initialRouteName: 'index' };

/**
 * The app's five sections, side by side; its button in the control pane opens one, and nothing else
 * does (ADR 0064: a swipe between tabs took drags meant for the page). Expo Router's own top tabs
 * (`expo-router/js-top-tabs`: react-native-tab-view over react-native-pager-view) with the bar at
 * the bottom, our `ControlPane` as the bar and swiping off. The pane floats: pages run to the screen's bottom edge
 * behind it and pad their end by its height (`useBottomSpace`). Every tab is drawn at launch with its title over a skeleton (`TabBody`, ADR 0044); its content draws the
 * first time it's opened. Screens pushed from a tab (workout, profile, …)
 * live in the parent stack and cover the pane.
 */
export default function TabsLayout() {
  const t = useTheme();
  return (
    <OverlayInsetProvider value={useBottomSpace('tabs')}>
    <TopTabs
      tabBarPosition="bottom"
      // Back from another tab returns to Dashboard, the initial route, not to the first tab.
      backBehavior="initialRoute"
      tabBar={(props: MaterialTopTabBarProps) => <Bar {...props} />}
      screenOptions={{ swipeEnabled: false, sceneStyle: { backgroundColor: t.colors.canvas } }}
    >
      {TABS.map((tab) => (
        <TopTabs.Screen key={tab.name} name={tab.name} />
      ))}
    </TopTabs>
    </OverlayInsetProvider>
  );
}

/** The pane, with each section's waiting count. */
function Bar(props: MaterialTopTabBarProps) {
  const badges = useTabBadges();
  return <ControlPane {...props} badges={badges} />;
}
