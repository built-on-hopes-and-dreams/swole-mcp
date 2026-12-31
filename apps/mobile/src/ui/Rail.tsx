import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeProvider';
import { glow } from './energy';

export interface RailPart {
  key: string;
  /** Its share of the rail's width. */
  weight?: number;
  /** 0 to 1. */
  fill: number;
  /** The one in progress: its track is lighter, and its fill glows. */
  live?: boolean;
}

/** How far something is, in parts side by side: a workout by its exercises, a routine's week by its workouts, or one part for a whole. Silent: what it says is up to the part around it. */
export function Rail({ parts, tinted }: { parts: readonly RailPart[]; /** It lies on a card in the theme's colours (ui/Card `aura`), where the plain track would be lost. */ tinted?: boolean }) {
  const t = useTheme();
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ flexDirection: 'row', gap: t.space.xs }}>
      {parts.map(({ key, ...p }) => (
        <Part key={key} {...p} track={tinted ? t.colors.accentSoft : p.live ? t.colors.edge : t.colors.raised} />
      ))}
    </View>
  );
}

function Part({ weight = 1, fill, live = false, track }: Omit<RailPart, 'key'> & { track: string }) {
  const t = useTheme();
  const shown = useSharedValue(fill);
  useEffect(() => {
    shown.value = withTiming(fill, { duration: t.motion.base, easing: Easing.out(Easing.cubic) });
  }, [fill, shown, t.motion.base]);
  // Width, not scale: a scaled bar would squash its rounded ends and its glow.
  const bar = useAnimatedStyle(() => ({ width: `${shown.value * 100}%` }));
  const h = t.effects.rail;
  return (
    <View style={{ flex: weight, height: h, borderRadius: t.radius.pill, backgroundColor: track }}>
      <Animated.View
        style={[
          // Solid, not the accent gradient: a 4 px line in a gradient reads as a smear (ADR 0035).
          { height: h, borderRadius: t.radius.pill, backgroundColor: t.colors.accent },
          // Only the one in progress glows, and only once it has something ticked.
          live && fill > 0 ? glow(t, 'sm') : null,
          bar,
        ]}
      />
    </View>
  );
}
