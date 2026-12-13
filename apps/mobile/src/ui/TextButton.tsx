import { Pressable, type PressableProps } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { Label } from './Text';

/** Quiet mono-label action (back, sign out, edit). */
export function TextButton({ label, glyph, tone = 'accent', ...p }: PressableProps & { label: string; glyph?: GlyphSlot; tone?: 'accent' | 'muted' | 'ink' }) {
  const t = useTheme();
  const color = { accent: t.colors.accent, muted: t.colors.inkMuted, ink: t.colors.ink }[tone];
  return (
    <Pressable
      hitSlop={12}
      accessibilityRole="button"
      {...p}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: t.space.xs, opacity: pressed || p.disabled ? 0.5 : 1 })}
    >
      {glyph ? <Glyph name={glyph} size={14} color={color} /> : null}
      <Label tone={tone}>{label}</Label>
    </Pressable>
  );
}
