import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { Label } from './Text';
import { CELL_H, FIXED_TEXT_MAX } from './cellSize';

/**
 * "3/5 ⌄" progress pill that doubles as the expand chevron. Turns success-green when done === total.
 * With `label` it shows that instead ("4 sets ⌄"), for plans with nothing to tick.
 * Purely visual: the surrounding card owns the press.
 */
export function CountBadge({ done = 0, total = 0, label, open }: { done?: number; total?: number; label?: string; open: boolean }) {
  const t = useTheme();
  const complete = label == null && total > 0 && done >= total;
  const turn = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    turn.value = withSpring(open ? 1 : 0, { ...t.motion.spring, overshootClamping: true });
  }, [open, turn, t.motion.spring]);
  const chevron = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 180}deg` }] }));
  const fg = complete ? t.colors.success : t.colors.inkMuted;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingLeft: 10,
        paddingRight: 6,
        height: CELL_H, // same as the info button and card actions beside it
        borderRadius: t.radius.pill,
      }}
    >
      <Label numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX} style={{ color: fg, fontVariant: ['tabular-nums'] }}>
        {label ?? `${done}/${total}`}
      </Label>
      <Animated.View style={chevron}>
        <Glyph name="chevron.down" size={14} color={fg} />
      </Animated.View>
    </View>
  );
}
