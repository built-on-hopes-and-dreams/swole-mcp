import { FIXED_TEXT_MAX } from './cellSize';
import { useState } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedProps, useAnimatedReaction, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import Svg, { Circle } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';
import { glow } from './energy';
import { Body, Label } from './Text';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const SIZE = 36;
const STROKE = 3;
const R = (SIZE - STROKE) / 2;
const C = 2 * Math.PI * R;

/**
 * "Hold 2 more seconds to <action>" pill with a ring that starts full and empties as the hold runs
 * down, like every countdown in the app (ADR 0037). Purely visual:
 * whoever owns the gesture drives `progress` (0 → 1). Hidden while progress is 0.
 */
export function HoldRing({ progress, seconds, action }: { progress: SharedValue<number>; seconds: number; action: string }) {
  const t = useTheme();
  const [left, setLeft] = useState(seconds);
  useAnimatedReaction(
    () => Math.max(1, Math.ceil((1 - progress.value) * seconds)),
    (n, prev) => {
      if (n !== prev) scheduleOnRN(setLeft, n);
    },
  );
  const ring = useAnimatedProps(() => ({ strokeDashoffset: C * progress.value }));
  const pill = useAnimatedStyle(() => {
    const shown = progress.value > 0 ? 1 : 0;
    return { opacity: shown, transform: [{ scale: 0.9 + 0.1 * shown }] };
  });

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: t.space.sm,
          paddingLeft: 6,
          paddingRight: t.space.md,
          paddingVertical: 6,
          borderRadius: SIZE,
          backgroundColor: t.colors.raised,
          borderWidth: t.effects.stroke,
          borderColor: t.colors.accent,
          ...glow(t, 'md'),
        },
        pill,
      ]}
    >
      <View style={{ width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' }}>
        <Svg width={SIZE} height={SIZE} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
          <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={t.colors.line} strokeWidth={STROKE} fill="none" />
          <AnimatedCircle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={R}
            stroke={t.colors.accent}
            strokeWidth={STROKE}
            fill="none"
            strokeDasharray={C}
            strokeLinecap="round"
            animatedProps={ring}
          />
        </Svg>
        <Body weight="700" maxFontSizeMultiplier={FIXED_TEXT_MAX} style={{ fontVariant: ['tabular-nums'] }}>{left}</Body>
      </View>
      <View>
        <Label tone="ink">Hold {left} more {left === 1 ? 'second' : 'seconds'}</Label>
        <Label>to {action}</Label>
      </View>
    </Animated.View>
  );
}
