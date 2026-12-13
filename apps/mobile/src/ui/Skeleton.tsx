import { useEffect, useRef } from 'react';
import { Animated, type DimensionValue, type ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

/** Theme-aware placeholder block; size it exactly like the content it stands in for (ADR 0003). */
export function Skeleton({ width, height, style }: { width: DimensionValue; height: number; style?: ViewStyle }) {
  const t = useTheme();
  const pulse = useRef(new Animated.Value(0.55)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.55, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return <Animated.View style={[{ width, height, backgroundColor: t.colors.skeleton, borderRadius: t.radius.sm, opacity: pulse }, style]} />;
}
