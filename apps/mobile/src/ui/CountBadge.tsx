import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { Label } from './Text';

/**
 * "3/5 ⌄" progress pill that doubles as the expand chevron. Turns success-green when done === total.
 * Purely visual: the surrounding card owns the press.
 */
export function CountBadge({ done, total, open }: { done: number; total: number; open: boolean }) {
  const t = useTheme();
  const complete = total > 0 && done >= total;
  const turn = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    turn.value = withSpring(open ? 1 : 0, { ...t.motion.spring, overshootClamping: true });
  }, [open, turn, t.motion.spring]);
  const chevron = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 180}deg` }] }));
  const fg = complete ? t.colors.onSuccess : t.colors.ink;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingLeft: 10,
        paddingRight: 6,
        height: 28,
        borderRadius: t.radius.sm,
        borderWidth: 1,
        borderColor: complete ? t.colors.success : t.colors.line,
        backgroundColor: complete ? t.colors.success : 'transparent',
      }}
    >
      <Label style={{ color: fg, letterSpacing: 0.5, fontSize: 12 }}>
        {done}/{total}
      </Label>
      <Animated.View style={chevron}>
        <Glyph name="chevron.down" size={14} color={fg} />
      </Animated.View>
    </View>
  );
}
