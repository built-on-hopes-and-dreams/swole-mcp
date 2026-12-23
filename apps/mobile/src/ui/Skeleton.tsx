import { useEffect, useRef } from 'react';
import { Animated, type DimensionValue, type ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

/**
 * Theme-aware placeholder block; size it exactly like the content it stands in for (ADR 0003). `still`: it
 * holds a place nothing is loading into yet, so it doesn't pulse: a pulse redraws the screen for as long as it runs.
 */
export function Skeleton({ width, height, style, still = false }: { width: DimensionValue; height: number; style?: ViewStyle; still?: boolean }) {
  const t = useTheme();
  const pulse = useRef(new Animated.Value(0.55)).current;
  useEffect(() => {
    if (still) return pulse.setValue(0.55);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.55, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, still]);
  return <Animated.View style={[{ width, height, backgroundColor: t.colors.skeleton, borderRadius: t.radius.sm, opacity: pulse }, style]} />;
}
