import type { ReactNode } from 'react';
import type { PressableProps } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { AnimatedPressable, softFill, usePressed } from './energy';
import { Label } from './Text';

export const CHIP_H = 32;
/** A tall chip's: a thumb hits it without looking. */
const TALL_H = 44;
/** The room at each side of a tall chip's words. */
export const CHIP_PAD = 8;

/**
 * Small rounded action with a glyph: card options (note, replace, remove). A soft fill, never an outline;
 * active: accent on a soft accent fill. It springs when pressed. Its text is always one whole line: the chip is as wide as its
 * words and as tall as the user's text size needs, so put chips in a row that wraps or scrolls (ChipRow),
 * never in equal shares of one.
 */
export function Chip({ label, glyph, mark, end, tone = 'ink', active, tall, ...p }: Omit<PressableProps, 'style'> & { label: string; glyph?: GlyphSlot; /** A mark in its own colours, in place of the glyph. */ mark?: ReactNode; /** After its words: what a tap does to it (a cross takes it off). */ end?: GlyphSlot; tone?: 'ink' | 'danger'; active?: boolean; /** One of a sheet's quick picks (ChipGrid). */ tall?: boolean }) {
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
          minHeight: tall ? TALL_H : CHIP_H,
          maxWidth: '100%',
          paddingVertical: 4,
          paddingHorizontal: tall ? CHIP_PAD : 12,
          borderRadius: t.radius.field,
          ...(active && !press.pressed ? softFill(t) : { backgroundColor: press.pressed ? t.colors.line : t.colors.raised }),
        },
        press.style,
      ]}
    >
      {glyph ? <Glyph name={glyph} size={14} color={color} /> : mark}
      <Label numberOfLines={1} style={[{ color, fontWeight: '700', flexShrink: 1 }, tall && { fontSize: t.type.body, lineHeight: 22, fontVariant: ['tabular-nums'] }]}>{label}</Label>
      {end ? <Glyph name={end} size={14} color={t.colors.inkMuted} /> : null}
    </AnimatedPressable>
  );
}
