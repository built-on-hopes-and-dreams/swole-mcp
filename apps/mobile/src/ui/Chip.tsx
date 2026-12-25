import type { PressableProps } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { AnimatedPressable, usePressed } from './energy';
import { usePlace } from './FormGroup';
import { Label } from './Text';

/**
 * Small outlined action with a glyph: card options (note, replace, remove). Active: accent on a soft
 * accent fill. It springs when pressed. Its text is always one whole line: the chip is as wide as its
 * words and as tall as the user's text size needs, so put chips in a row that wraps or scrolls (ChipRow),
 * never in equal shares of one. `fill`: chips that share a wrapping row edge to edge (the rest presets).
 */
export function Chip({ label, glyph, tone = 'ink', active, fill, ...p }: Omit<PressableProps, 'style'> & { label: string; glyph?: GlyphSlot; tone?: 'ink' | 'danger'; active?: boolean; fill?: boolean }) {
  const t = useTheme();
  const press = usePressed(t, p);
  // In a group the group is the frame: a soft fill in place of the outline.
  const grouped = usePlace() !== 'none';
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
          minHeight: 32,
          maxWidth: '100%',
          flexGrow: fill ? 1 : 0,
          paddingVertical: 2,
          paddingHorizontal: fill ? t.space.xs : 10,
          borderRadius: t.radius.sm,
          borderWidth: t.effects.stroke,
          borderColor: grouped ? 'transparent' : active ? t.colors.accent : t.colors.edge,
          backgroundColor: press.pressed ? t.colors.line : active ? t.colors.accentSoft : grouped ? t.colors.raised : 'transparent',
          opacity: p.disabled ? 0.5 : 1,
        },
        press.style,
      ]}
    >
      {glyph ? <Glyph name={glyph} size={14} color={color} /> : null}
      <Label numberOfLines={1} style={{ color, letterSpacing: 1, fontWeight: '700', flexShrink: 1 }}>{label}</Label>
    </AnimatedPressable>
  );
}
