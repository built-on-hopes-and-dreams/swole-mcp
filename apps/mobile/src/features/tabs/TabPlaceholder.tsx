import { View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { PlannedList, type PlannedItem } from '../../ui/PlannedList';
import { Screen } from '../../ui/Screen';
import { TabHeader } from '../../ui/TabHeader';
import { TabBody } from '../../ui/TabSkeleton';
import type { TabName } from '../../navigation/tabs';
import { Label } from '../../ui/Text';

/** A tab whose features aren't built yet: says what it will hold, nothing to press. */
export function TabPlaceholder({ tab, title, sub, planned }: { tab: TabName; title: string; sub: string; planned: readonly PlannedItem[] }) {
  const t = useTheme();
  return (
    <Screen>
      <TabHeader title={title} sub={sub} />
      <TabBody tab={tab}>
        <View style={{ gap: t.space.sm }}>
          <Label>Coming to this tab</Label>
          <PlannedList items={planned} />
        </View>
      </TabBody>
    </Screen>
  );
}
