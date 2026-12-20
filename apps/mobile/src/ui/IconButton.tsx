import { Pressable, type PressableProps } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';

/** Glyph-only round button (exercise info, …). Needs `accessibilityLabel`: there is no text. */
export function IconButton({ glyph, size = 20, accessibilityLabel, ...p }: Omit<PressableProps, 'style'> & { glyph: GlyphSlot; size?: number; accessibilityLabel: string }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={8}
      {...p}
      style={({ pressed }) => ({
        width: size + 16,
        height: size + 16,
        borderRadius: (size + 16) / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? t.colors.raised : 'transparent',
        // Nothing to do here now (the last day, the last month): faded like a dimmed control.
        opacity: p.disabled ? t.effects.focusDim : 1,
      })}
      accessibilityState={{ disabled: !!p.disabled }}
    >
      <Glyph name={glyph} size={size} color={t.colors.inkMuted} />
    </Pressable>
  );
}
