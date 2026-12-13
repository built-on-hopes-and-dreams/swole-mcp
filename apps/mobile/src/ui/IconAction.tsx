import { useState } from 'react';
import { Pressable, View, type PressableProps } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { Label } from './Text';

/**
 * Square glyph-only action for tight rows (card actions). Holding it shows its label as a tooltip
 * under the button until the finger lifts; a tap just acts. `badge` puts short text next to the
 * glyph (e.g. the shared rest, "1:30"). Screen readers get `label` as the name.
 */
export function IconAction({
  glyph,
  label,
  badge,
  tone = 'ink',
  active,
  size = 36,
  ...p
}: Omit<PressableProps, 'style' | 'children'> & { glyph: GlyphSlot; label: string; badge?: string; tone?: 'ink' | 'danger'; active?: boolean; size?: number }) {
  const t = useTheme();
  const [tip, setTip] = useState(false);
  // Neutral even when active (ADR 0017: accent is for the primary action); the badge shows state.
  const color = tone === 'danger' ? t.colors.danger : t.colors.ink;
  return (
    // zIndex: the tooltip draws over the rows below this one.
    <View style={{ zIndex: tip ? 10 : 0 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: !!active }}
        hitSlop={4}
        delayLongPress={350}
        {...p}
        onLongPress={() => setTip(true)}
        onPressOut={(e) => {
          setTip(false);
          p.onPressOut?.(e);
        }}
        style={({ pressed }) => ({
          height: size,
          minWidth: size,
          paddingHorizontal: badge ? 8 : 0,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          borderRadius: t.radius.sm,
          backgroundColor: pressed ? t.colors.line : t.colors.surface,
        })}
      >
        <Glyph name={glyph} size={16} color={color} />
        {badge ? <Label style={{ color, fontVariant: ['tabular-nums'] }}>{badge}</Label> : null}
      </Pressable>
      {tip ? (
        // Wide transparent box so the label sizes to its text, not to the 36 px button.
        <Animated.View
          entering={FadeIn.duration(120)}
          exiting={FadeOut.duration(100)}
          pointerEvents="none"
          style={{ position: 'absolute', top: size + 6, left: 0, width: 220, alignItems: 'flex-start' }}
        >
          <View style={{ paddingHorizontal: 8, paddingVertical: 5, borderRadius: t.radius.sm, backgroundColor: t.colors.ink }}>
            <Label numberOfLines={1} style={{ color: t.colors.canvas }}>
              {label}
            </Label>
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}
