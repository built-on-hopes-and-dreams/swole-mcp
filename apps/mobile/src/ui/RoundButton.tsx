import { Pressable, type PressableProps } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { controlHeight } from './nest';

/** A GhostButton with only a glyph, as tall as one and round, to stand beside them. Needs `accessibilityLabel`: there is no text. */
export function RoundButton({ glyph, accessibilityLabel, ...p }: Omit<PressableProps, 'style'> & { glyph: GlyphSlot; accessibilityLabel: string }) {
  const t = useTheme();
  const size = controlHeight(t);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!p.disabled }}
      {...p}
      style={({ pressed }) => ({ width: size, height: size, borderRadius: t.radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? t.colors.line : t.colors.raised })}
    >
      <Glyph name={glyph} size={18} color={p.disabled ? t.colors.edge : t.colors.ink} />
    </Pressable>
  );
}
