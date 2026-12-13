import { Pressable, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Label } from './Text';

/** Text tabs with an accent underline on the selected one (sign-in mode, exercise info, …). */
export function Tabs<K extends string>({ tabs, value, onChange }: { tabs: readonly { key: K; label: string }[]; value: K; onChange: (k: K) => void }) {
  const t = useTheme();
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: t.space.lg }}>
      {tabs.map((tab) => (
        <Pressable key={tab.key} onPress={() => onChange(tab.key)} accessibilityRole="tab" accessibilityState={{ selected: value === tab.key }} hitSlop={8}>
          <Label tone={value === tab.key ? 'ink' : 'muted'}>{tab.label}</Label>
          <View style={{ height: 2, marginTop: 6, backgroundColor: value === tab.key ? t.colors.accent : 'transparent' }} />
        </Pressable>
      ))}
    </View>
  );
}
