import type { PressableProps } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { AnimatedPressable, usePressed } from './energy';
import { Label } from './Text';

/** Small outlined action with a glyph: card options (note, replace, remove). Active: accent on a soft accent fill. It springs when pressed. */
export function Chip({ label, glyph, tone = 'ink', active, ...p }: Omit<PressableProps, 'style'> & { label: string; glyph?: GlyphSlot; tone?: 'ink' | 'danger'; active?: boolean }) {
  const t = useTheme();
  const press = usePressed(t, p);
  const color = p.disabled ? t.colors.inkMuted : tone === 'danger' ? t.colors.danger : active ? t.colors.accent : t.colors.ink;
  return (
    <AnimatedPressable
      accessibilityRole="button"
      hitSlop={4}
      {...p}
      {...press.handlers}
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          height: 32,
          paddingHorizontal: 10,
          borderRadius: t.radius.sm,
          borderWidth: t.effects.stroke,
          borderColor: active ? t.colors.accent : t.colors.edge,
          backgroundColor: press.pressed ? t.colors.raised : active ? t.colors.accentSoft : 'transparent',
          opacity: p.disabled ? 0.5 : 1,
        },
        press.style,
      ]}
    >
      {glyph ? <Glyph name={glyph} size={14} color={color} /> : null}
      <Label style={{ color, letterSpacing: 1, fontWeight: '700' }}>{label}</Label>
    </AnimatedPressable>
  );
}
