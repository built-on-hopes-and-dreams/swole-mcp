import { useCallback } from 'react';
import { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';

/** A quick side-to-side "no" shake. Spread `style` on an Animated.View and call `shake()`. */
export function useShake(distance = 10) {
  const x = useSharedValue(0);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const shake = useCallback(() => {
    const d = { duration: 55 };
    x.value = withSequence(
      withTiming(-distance, d),
      withTiming(distance, d),
      withTiming(-distance * 0.7, d),
      withTiming(distance * 0.7, d),
      withTiming(-distance * 0.3, d),
      withTiming(0, d),
    );
  }, [distance, x]);
  return { style, shake };
}
