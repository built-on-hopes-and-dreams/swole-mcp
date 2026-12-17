import { Pressable, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { glow } from './energy';
import { Label } from './Text';

/** Text tabs with a glowing accent underline on the selected one (sign-in mode, exercise info, …). */
export function Tabs<K extends string>({ tabs, value, onChange }: { tabs: readonly { key: K; label: string }[]; value: K; onChange: (k: K) => void }) {
  const t = useTheme();
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: t.space.lg }}>
      {tabs.map((tab) => (
        <Pressable key={tab.key} onPress={() => onChange(tab.key)} accessibilityRole="tab" accessibilityState={{ selected: value === tab.key }} hitSlop={8}>
          <Label tone={value === tab.key ? 'ink' : 'muted'} style={{ fontWeight: '700' }}>
            {tab.label}
          </Label>
          <View style={{ height: 3, marginTop: 5, borderRadius: t.radius.pill, ...(value === tab.key ? { backgroundColor: t.colors.accent, ...glow(t, 'sm') } : null) }} />
        </Pressable>
      ))}
    </View>
  );
}
