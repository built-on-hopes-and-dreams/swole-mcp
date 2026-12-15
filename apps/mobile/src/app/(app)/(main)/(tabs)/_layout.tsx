import { View } from 'react-native';
import { TabList, TabSlot, TabTrigger, Tabs } from 'expo-router/ui';
import { TABS } from '../../../../navigation/tabs';
import { useTabBadges } from '../../../../navigation/useTabBadges';
import { ControlPane, PaneButton } from '../../../../ui/ControlPane';

// Open on Dashboard though it sits third; Back from another tab returns here (initialRoute).
export const unstable_settings = { initialRouteName: 'index' };

/**
 * The app's five sections behind a bottom control pane. Headless expo-router tabs (expo-router/ui)
 * so the pane is our own kit component and themeable (ADR 0018). Screens pushed from a tab
 * (workout, profile, …) live in the parent stack and cover the pane.
 */
export default function TabsLayout() {
  const badges = useTabBadges();
  return (
    <Tabs style={{ flex: 1 }}>
      <View style={{ flex: 1 }}>
        <TabSlot />
      </View>
      <TabList asChild>
        <ControlPane>
          {TABS.map((tab) => (
            <TabTrigger key={tab.name} name={tab.name} href={tab.href} asChild>
              <PaneButton label={tab.label} glyph={tab.glyph} raised={'raised' in tab && tab.raised} badge={badges[tab.name] ?? 0} />
            </TabTrigger>
          ))}
        </ControlPane>
      </TabList>
    </Tabs>
  );
}
