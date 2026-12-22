import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

/**
 * A card's frame (the lifestyle cards, plan and stack cards): surface, a hairline frame, the md radius
 * and padding, its parts `gap` apart. With `onPress` the whole card is one button that lifts to
 * `raised` while pressed; `label` names it for screen readers.
 */
export function Card({ gap = 'sm', onPress, label, children }: { gap?: 'sm' | 'md'; onPress?: () => void; label?: string; children: ReactNode }) {
  const t = useTheme();
  const frame = { gap: t.space[gap], padding: t.space.md, borderRadius: t.radius.md, borderWidth: t.effects.hairline, borderColor: t.colors.line };
  if (!onPress) return <View style={{ ...frame, backgroundColor: t.colors.surface }}>{children}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => ({ ...frame, backgroundColor: pressed ? t.colors.raised : t.colors.surface })}>
      {children}
    </Pressable>
  );
}
