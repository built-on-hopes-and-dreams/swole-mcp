import { View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { Masthead } from '../../ui/Masthead';
import { PlannedList, type PlannedItem } from '../../ui/PlannedList';
import { Screen } from '../../ui/Screen';
import { Body, Display, Label } from '../../ui/Text';

/** A tab whose features aren't built yet: says what it will hold, nothing to press. */
export function TabPlaceholder({ title, sub, planned }: { title: string; sub: string; planned: readonly PlannedItem[] }) {
  const t = useTheme();
  return (
    <Screen>
      <Masthead />
      <View style={{ marginTop: t.space.xl, gap: t.space.sm }}>
        <Display size={32}>{title}</Display>
        <Body tone="muted">{sub}</Body>
      </View>
      <View style={{ marginTop: t.space.xl, gap: t.space.sm }}>
        <Label>Coming to this tab</Label>
        <PlannedList items={planned} />
      </View>
    </Screen>
  );
}
