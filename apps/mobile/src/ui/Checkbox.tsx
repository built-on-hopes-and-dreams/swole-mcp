import { useEffect, useRef } from 'react';
import { Pressable } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { perfLap, perfStart } from '../lib/perf';

/**
 * Square tick box. Checked = solid success fill. Big hit area for sweaty thumbs. Ticking (not
 * mounting checked) pops the tick in over the theme's base duration, on the UI thread.
 */
export function Checkbox({ checked, onPress, label, size = 32 }: { checked: boolean; onPress: () => void; label: string; size?: number }) {
  const t = useTheme();
  const scale = useSharedValue(1);
  const was = useRef(checked);

  useEffect(() => {
    if (checked && !was.current) {
      scale.value = 0.3;
      scale.value = withTiming(1, { duration: t.motion.base, easing: Easing.out(Easing.back(2)) });
    }
    was.current = checked;
  }, [checked, scale, t.motion.base]);

  const pop = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <Pressable
      // Dev timing: a late tick is either a late press (finger up → onPress) or a slow update after it.
      onPressIn={() => perfStart('checkbox')}
      onPress={() => {
        perfLap('checkbox', 'tick: finger down to press', true);
        onPress();
      }}
      hitSlop={8}
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: t.radius.sm,
        borderWidth: 1.5,
        borderColor: checked ? t.colors.success : pressed ? t.colors.ink : t.colors.line,
        backgroundColor: checked ? t.colors.success : pressed ? t.colors.surface : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      })}
    >
      {checked ? (
        <Animated.View style={pop}>
          <Glyph name="check" size={size * 0.62} color={t.colors.onSuccess} />
        </Animated.View>
      ) : null}
    </Pressable>
  );
}
