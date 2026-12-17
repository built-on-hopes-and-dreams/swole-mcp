import { useState } from 'react';
import { View, type PressableProps } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { AnimatedPressable, usePressed } from './energy';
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
  const press = usePressed(t, {
    onPressIn: p.onPressIn,
    onPressOut: (e) => {
      setTip(false);
      p.onPressOut?.(e);
    },
  });
  // Active (a rest time set, a note written) lights in the accent (ADR 0032).
  const color = tone === 'danger' ? t.colors.danger : active ? t.colors.accent : t.colors.ink;
  return (
    // zIndex: the tooltip draws over the rows below this one.
    <View style={{ zIndex: tip ? 10 : 0 }}>
      <AnimatedPressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: !!active }}
        hitSlop={4}
        delayLongPress={350}
        {...p}
        {...press.handlers}
        onLongPress={() => setTip(true)}
        style={[
          {
            height: size,
            minWidth: size,
            paddingHorizontal: badge ? 8 : 0,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            borderRadius: t.radius.sm,
            backgroundColor: press.pressed ? t.colors.line : active && tone !== 'danger' ? t.colors.accentSoft : t.colors.raised,
          },
          press.style,
        ]}
      >
        <Glyph name={glyph} size={16} color={color} />
        {badge ? <Label style={{ color, fontVariant: ['tabular-nums'] }}>{badge}</Label> : null}
      </AnimatedPressable>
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
