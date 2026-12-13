import { Pressable, type PressableProps } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { Label } from './Text';

/** Small outlined action with a glyph: card options (note, replace, remove). */
export function Chip({ label, glyph, tone = 'ink', active, ...p }: PressableProps & { label: string; glyph?: GlyphSlot; tone?: 'ink' | 'danger'; active?: boolean }) {
  const t = useTheme();
  const color = p.disabled ? t.colors.inkMuted : tone === 'danger' ? t.colors.danger : active ? t.colors.accent : t.colors.ink;
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={4}
      {...p}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        height: 32,
        paddingHorizontal: 10,
        borderRadius: t.radius.sm,
        borderWidth: 1,
        borderColor: active ? t.colors.accent : t.colors.line,
        backgroundColor: pressed ? t.colors.surface : 'transparent',
        opacity: p.disabled ? 0.5 : 1,
      })}
    >
      {glyph ? <Glyph name={glyph} size={14} color={color} /> : null}
      <Label style={{ color, letterSpacing: 1 }}>{label}</Label>
    </Pressable>
  );
}
