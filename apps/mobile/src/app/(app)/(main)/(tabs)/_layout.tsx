import TopTabs, { type MaterialTopTabBarProps } from 'expo-router/js-top-tabs';
import { TABS } from '../../../../navigation/tabs';
import { useTabBadges } from '../../../../navigation/useTabBadges';
import { useTheme } from '../../../../theme/ThemeProvider';
import { ControlPane } from '../../../../ui/ControlPane';
import { TabSkeleton } from '../../../../ui/TabSkeleton';

// Open on Dashboard though it sits third; Back from another tab returns here (initialRoute).
export const unstable_settings = { initialRouteName: 'index' };

/**
 * The app's five sections, side by side: swipe left or right to the next one, as in Instagram, or
 * tap its button in the control pane (ADR 0018, 0042). Expo Router's own swipeable tabs
 * (`expo-router/js-top-tabs`: react-native-tab-view over react-native-pager-view) with the bar at
 * the bottom and our `ControlPane` as the bar, so a swipe and a tap are one navigator's state. A tab
 * not opened yet shows `TabSkeleton` until it draws. Screens pushed from a tab (workout, profile, …)
 * live in the parent stack and cover the pane.
 */
export default function TabsLayout() {
  const t = useTheme();
  return (
    <TopTabs
      tabBarPosition="bottom"
      // Back from another tab returns to Dashboard, the initial route, not to the first tab.
      backBehavior="initialRoute"
      tabBar={(props: MaterialTopTabBarProps) => <Bar {...props} />}
      // Lazy: a tab draws when first visited, showing its skeleton until then.
      screenOptions={{ lazy: true, sceneStyle: { backgroundColor: t.colors.canvas } }}
    >
      {TABS.map((tab, index) => (
        <TopTabs.Screen key={tab.name} name={tab.name} options={{ lazyPlaceholder: () => <TabSkeleton label={tab.label} index={index} /> }} />
      ))}
    </TopTabs>
  );
}

/** The pane, with each section's waiting count. */
function Bar(props: MaterialTopTabBarProps) {
  const badges = useTabBadges();
  return <ControlPane {...props} badges={badges} />;
}
