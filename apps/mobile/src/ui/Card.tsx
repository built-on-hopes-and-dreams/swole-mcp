import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Display, Label } from './Text';

/**
 * A card's frame (the lifestyle cards, plan and stack cards): surface, the lg radius and
 * padding, its parts `gap` apart. With `onPress` the whole card is one button that lifts to
 * `raised` while pressed; `label` names it for screen readers.
 */
export function Card({ gap = 'sm', onPress, label, children }: { gap?: 'sm' | 'md'; onPress?: () => void; label?: string; children: ReactNode }) {
  const t = useTheme();
  const frame = { gap: t.space[gap], padding: t.space.md, borderRadius: t.radius.lg, borderCurve: 'continuous' as const };
  if (!onPress) return <View style={{ ...frame, backgroundColor: t.colors.surface }}>{children}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => ({ ...frame, backgroundColor: pressed ? t.colors.raised : t.colors.surface })}>
      {children}
    </Pressable>
  );
}

/** A card's own name, with something about it at the end (a trend, the kind of day). */
export function CardTitle({ title, aside }: { title: string; aside?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.space.sm }}>
      <Display accessibilityRole="header" size={t.type.heading} style={{ flexShrink: 1 }}>
        {title}
      </Display>
      {typeof aside === 'string' ? <Label style={{ flexShrink: 1, textAlign: 'right' }}>{aside}</Label> : aside}
    </View>
  );
}
