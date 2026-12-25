import { Pressable, type PressableProps } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { CountDot } from './CountDot';
import { controlHeight } from './nest';

/** A GhostButton with only a glyph, as tall as one and round, to stand beside them. Needs `accessibilityLabel`: there is no text. */
export function RoundButton({ glyph, accessibilityLabel, count = 0, ...p }: Omit<PressableProps, 'style'> & { glyph: GlyphSlot; accessibilityLabel: string; /** What waits behind it, on its corner; 0 shows nothing. */ count?: number }) {
  const t = useTheme();
  const size = controlHeight(t);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={count ? `${accessibilityLabel}, ${count} new` : accessibilityLabel}
      accessibilityState={{ disabled: !!p.disabled }}
      {...p}
      style={({ pressed }) => ({ width: size, height: size, borderRadius: t.radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? t.colors.line : t.colors.raised })}
    >
      <Glyph name={glyph} size={18} color={p.disabled ? t.colors.edge : t.colors.ink} />
      {count ? <CountDot count={count} style={{ top: 0, right: 0 }} /> : null}
    </Pressable>
  );
}
