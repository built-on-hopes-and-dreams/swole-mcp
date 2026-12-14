import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { Body, Label } from './Text';

/** Hairline-separated list of NavRows (settings-style menu). */
export function NavList({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <View style={{ borderTopWidth: 1, borderColor: t.colors.line }}>{children}</View>;
}

/** One tappable row: mono label, current value underneath, forward arrow. Navigates on press, never awaits. */
export function NavRow({
  label,
  value,
  onPress,
  tone = 'ink',
  accessory,
  accessoryLabel,
}: {
  label: string;
  value?: string;
  onPress: () => void;
  tone?: 'ink' | 'danger';
  /** A small mark before the arrow, such as a medal. */
  accessory?: ReactNode;
  /** What the mark says to a screen reader ("2 records, best gold"). */
  accessoryLabel?: string;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[label, value, accessoryLabel].filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: t.space.md,
        paddingVertical: t.space.md,
        borderBottomWidth: 1,
        borderColor: t.colors.line,
        backgroundColor: pressed ? t.colors.surface : 'transparent',
      })}
    >
      <View style={{ flex: 1, gap: 4 }}>
        <Label tone={tone === 'danger' ? 'danger' : 'muted'}>{label}</Label>
        {value ? <Body weight="700" style={{ fontSize: 18 }} numberOfLines={1}>{value}</Body> : null}
      </View>
      {accessory}
      {tone === 'ink' ? <Glyph name="arrow.forward" size={16} color={t.colors.inkMuted} /> : null}
    </Pressable>
  );
}
