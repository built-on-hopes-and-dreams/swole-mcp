import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Body, Label } from './Text';

export interface PlannedItem {
  title: string;
  line: string;
}

/** Things a screen will hold but doesn't yet: surface-filled rows, not pressable. */
export function PlannedList({ items }: { items: readonly PlannedItem[] }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.sm }}>
      {items.map((item) => (
        <View key={item.title} style={{ backgroundColor: t.colors.surface, borderRadius: t.radius.md, padding: t.space.md, gap: 4 }}>
          <Body weight="700">{item.title}</Body>
          <Label>{item.line}</Label>
        </View>
      ))}
    </View>
  );
}
